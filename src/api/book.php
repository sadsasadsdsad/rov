<?php
/* ==========================================================================
 * book.php — одна книга целиком (метаданные + все главы в content)
 *   GET    ?id=… → {book}
 *   PUT    ?id=… ← книга JSON  → {ok} | {ok:false, stale:true} (LWW)
 *   DELETE ?id=… → {ok}
 * ========================================================================== */
require __DIR__ . '/bootstrap.php';

$u = require_user();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$id = preg_replace('/[^a-zA-Z0-9_\-]/', '', (string)($_GET['id'] ?? ''));
if ($id === '' || strlen($id) > 40) json_err(400, 'bad id');   /* колонка id — VARCHAR(40) */

/* ---------- подпись рукописи ----------
   Одна и та же книга могла приехать с НОВЫМ id (потеря localStorage,
   второе устройство, старый клиент) — тогда в базе и в каталоге появлялись
   две одинаковые строки. Подпись — sha1 текста содержательных глав:
   id глав, время и оформление в неё не входят, поэтому копия с другим id
   совпадает с оригиналом. */
function book_sig(array $b): string
{
    $parts = [];
    foreach ((array)($b['chapters'] ?? []) as $ch) {
        if (!is_array($ch)) continue;
        if ((string)($ch['kind'] ?? '') === 'notes') continue;   /* Заметки не печатаются */
        $html = (string)($ch['html'] ?? '');
        if ($html === '') continue;
        if (preg_match('/<h1[^>]*>([\s\S]*?)<\/h1>/i', $html, $m)) {
            $h1 = trim(html_entity_decode(strip_tags($m[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
            if (preg_match('/^памятка$/iu', $h1)) continue;      /* служебная Памятка */
        }
        $txt = preg_replace('/<\/(p|h[1-6]|div|li|blockquote)>/i', ' ', $html);
        $txt = html_entity_decode(strip_tags((string)$txt), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $txt = trim(preg_replace('/\s+/u', ' ', $txt));
        if ($txt === '') continue;
        $parts[] = $txt;
    }
    return $parts ? sha1(implode("\n", $parts)) : '';
}

/** Своя книга с тем же названием, автором и тем же текстом глав (или null). */
function book_twin(string $userId, array $b): ?array
{
    $sig = book_sig($b);
    if ($sig === '') return null;
    $title  = mb_strtolower(trim((string)($b['title'] ?? '')), 'UTF-8');
    $author = trim((string)($b['author'] ?? ''));
    $rows = db_all('SELECT id, title, author, updated, visibility, share_token FROM books WHERE user_id = ?', [$userId]);
    foreach ($rows as $r) {
        if (mb_strtolower(trim((string)$r['title']), 'UTF-8') !== $title) continue;
        if (trim((string)$r['author']) !== $author) continue;
        $full = db_one('SELECT content FROM books WHERE id = ?', [(string)$r['id']]);
        $stored = $full ? json_decode((string)$full['content'], true) : null;
        if (is_array($stored) && book_sig($stored) === $sig) {
            $r['content'] = (string)$full['content'];
            return $r;
        }
    }
    return null;
}

if ($method === 'GET' || $method === 'HEAD') {
    $row = db_one('SELECT content, visibility FROM books WHERE id = ? AND user_id = ?', [$id, $u['id']]);
    if (!$row) json_err(404, 'book not found');
    $b = json_decode((string)$row['content'], true);
    if (!is_array($b)) json_err(500, 'corrupt book');
    /* колонка visibility — истина в последней инстанции: модерация
       (moderate.php) снимает публикацию, не переписывая content-блоб,
       и в ответе не должно оставаться устаревшее значение */
    $b['visibility'] = (string)$row['visibility'];
    json_out(['book' => $b]);
}

guard();

if ($method === 'PUT' || $method === 'POST') {
    $b = read_json();
    if (!is_array($b)) json_err(400, 'bad book');
    $b['id'] = $id;
    $b['title'] = mb_substr((string)($b['title'] ?? 'Без названия'), 0, 255);
    $b['author'] = mb_substr((string)($b['author'] ?? ''), 0, 255);
    $b['updated'] = isset($b['updated']) ? (int)$b['updated'] : ts();
    /* F10: часы клиента впереди больше чем на 10 минут — не даём им
       вечным «будущим» выигрывать LWW у всех устройств */
    if ($b['updated'] > ts() + 600000) $b['updated'] = ts();
    if ($b['updated'] < 0) $b['updated'] = ts();

    $row = db_one('SELECT user_id, updated, visibility, share_token, content FROM books WHERE id = ?', [$id]);
    if ($row) {
        if ((string)$row['user_id'] !== (string)$u['id']) json_err(403, 'not your book');
        if ((int)$row['updated'] > $b['updated']) {
            json_out(['ok' => false, 'stale' => true, 'updated' => (int)$row['updated']]);
        }
    } else {
        /* новая строка с новым id, но у пользователя уже есть эта же
           рукопись под старым id — обновляем её, а не плодим двойника */
        $twin = book_twin((string)$u['id'], $b);
        if ($twin) {
            $id = (string)$twin['id'];
            $b['id'] = $id;
            $row = [
                'user_id'     => $u['id'],
                'updated'     => (int)$twin['updated'],
                'visibility'  => (string)$twin['visibility'],
                'share_token' => (string)$twin['share_token'],
                'content'     => (string)$twin['content'],
            ];
        }
    }

    /* доступ: тело запроса, иначе значение в колонке, иначе закрытая */
    $hasVis = array_key_exists('visibility', $b);
    $b['visibility'] = in_array($b['visibility'] ?? '', ['private', 'unlisted', 'public'], true)
        ? $b['visibility'] : 'private';
    if (!$hasVis && $row) $b['visibility'] = (string)$row['visibility'];

    /* токен ссылки: живёт в колонке share_token, в content не попадает */
    $token = $row ? (string)$row['share_token'] : '';
    $reqToken = preg_replace('/[^a-f0-9]/', '', strtolower((string)($b['share_token'] ?? '')));
    if (strlen($reqToken) !== 32) $reqToken = '';   /* F9: только 32-hex, иначе игнорируем */
    unset($b['share_token']);
    if ($b['visibility'] !== 'private') {
        if ($reqToken !== '') $token = $reqToken;
        elseif ($token === '') $token = bin2hex(random_bytes(16));
        /* F9: токен должен быть уникален (дубли делают ссылку неоднозначной) —
           коллизия чужого токена (например, бэкап-восстановление) → новый */
        for ($i = 0; $i < 8; $i++) {
            $c = db_one('SELECT id FROM books WHERE share_token = ?', [$token]);
            if ($c === null || (string)$c['id'] === $id) break;
            $token = bin2hex(random_bytes(16));
        }
    }

    /* F11: частичный PUT (без ключа chapters) не должен затирать текст —
       главы берутся из текущей записи. Пустой массив остаётся пустым:
       это настоящое «удалили все главы». */
    if (!isset($b['chapters']) || !is_array($b['chapters'])) {
        $cur = $row ? json_decode((string)$row['content'], true) : null;
        $b['chapters'] = (is_array($cur) && isset($cur['chapters']) && is_array($cur['chapters']))
            ? $cur['chapters'] : [];
    }

    $content = json_encode($b, JSON_UNESCAPED_UNICODE);
    if ($content === false) json_err(422, 'bad book json');
    /* MEDIUMTEXT держит максимум 16777215 байт — лимит строго меньше
       max_book_bytes (16 МБ), иначе MySQL обрежет/упадёт на последнем байте */
    if (strlen($content) >= (int)cfg()['max_book_bytes']) json_err(413, 'book too big');

    $tokBind = $token !== '' ? $token : null;   /* без токена — NULL, а не '' */
    if ($row) {
        /* F12: запись условная (AND updated <= ?): параллельный более свежий
           PUT, прошедший проверку выше, больше не затирается вслепую */
        $n = db_run(
            'UPDATE books SET title = ?, author = ?, updated = ?, visibility = ?, share_token = ?, content = ?, version = version + 1 WHERE id = ? AND updated <= ?',
            [$b['title'], $b['author'], $b['updated'], $b['visibility'], $tokBind, $content, $id, $b['updated']]
        );
        if ($n === 0) {
            $again = db_one('SELECT updated FROM books WHERE id = ?', [$id]);
            if ($again && (int)$again['updated'] > $b['updated']) {
                json_out(['ok' => false, 'stale' => true, 'updated' => (int)$again['updated']]);
            }
        }
    } else {
        try {
            db_run(
                'INSERT INTO books(id,user_id,title,author,updated,visibility,share_token,content,version) VALUES(?,?,?,?,?,?,?,?,1)',
                [$id, $u['id'], $b['title'], $b['author'], $b['updated'], $b['visibility'], $tokBind, $content]
            );
        } catch (PDOException $e) {
            /* гонка: книга с этим id уже вставлена параллельным запросом —
               повторяем как UPDATE (LWW уже проверен выше) */
            $own = db_one('SELECT user_id FROM books WHERE id = ?', [$id]);
            if (!$own || (string)$own['user_id'] !== (string)$u['id']) json_err(409, 'id conflict');
            db_run(
                'UPDATE books SET title = ?, author = ?, updated = ?, visibility = ?, share_token = ?, content = ?, version = version + 1 WHERE id = ?',
                [$b['title'], $b['author'], $b['updated'], $b['visibility'], $tokBind, $content, $id]
            );
        }
    }
    json_out([
        'ok' => true,
        'id' => $id,                 /* сервер мог склеить новую строку со старой */
        'updated' => $b['updated'],
        'visibility' => $b['visibility'],
        'share_token' => $token !== '' ? $token : null,
    ]);
}

if ($method === 'DELETE') {
    db_run('DELETE FROM books WHERE id = ? AND user_id = ?', [$id, $u['id']]);
    json_out(['ok' => true]);
}

json_err(405, 'method not allowed');
