<?php
/* ==========================================================================
 * fm.php — релей «Черновик → GigaChat» (Cloud.ru Foundation Models).
 *
 *   Браузер шлёт сюда предложения главы, а PHP уходит в OpenAI-совместимый
 *   endpoint Cloud.ru Foundation Models:
 *     POST https://foundation-models.api.cloud.ru/v1/chat/completions
 *   Ключ живёт ТОЛЬКО на сервере: переменная окружения CHEROVIK_FM_KEY или
 *   файл .fmkey в корне репозитория (рядом с .aikey/.dbpass, в git не
 *   попадает, права root:www-data 640). В браузер и в ответы ключ не
 *   попадает.
 *
 *   GET  /api/fm.php   → {"ok":true,"configured":bool,"model":"…"} (health)
 *   POST /api/fm.php   → тело {"messages":[…],"temperature":0.2,
 *                              "max_tokens":400}
 *                        → 200 {"ok":true,"content":"…","model":"…"}
 *   Ошибки: HTTP-статус + {"ok":false,"error":{"code":"…","message":"…"}}.
 *
 *   Модель по умолчанию: GigaChat/GigaChat-4-708B-A41; переопределяется
 *   переменной CHEROVIK_FM_MODEL. Endpoint для локальных тестов —
 *   CHEROVIK_FM_ENDPOINT.
 *
 *   Файл самодостаточен намеренно (как ai.php): bootstrap.php тянет сессию
 *   и базу, а релею нужны только origin-проверка и таймауты.
 * ========================================================================== */
declare(strict_types=1);

const FM_ENDPOINT_DEFAULT = 'https://foundation-models.api.cloud.ru/v1/chat/completions';
const FM_MODEL_DEFAULT    = 'GigaChat/GigaChat-4-708B-A41';
const FM_MAX_BODY         = 128 * 1024;   /* предел тела запроса от браузера */
const FM_MAX_CHARS        = 64000;        /* суммарный размер messages (байты UTF-8) */
const FM_MAX_MESSAGES     = 8;
const FM_MAX_TOKENS       = 1024;
const FM_TIMEOUT          = 45;           /* сек: укладываемся в 60 с nginx */

/* ── Мелкие помощники ─────────────────────────────────────────────────── */
function fm_json(int $code, array $payload): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

/** Ошибка релея: фронтенд отличает её по error.code. */
function fm_fail(int $code, string $kind, string $detail): void
{
    fm_json($code, [
        'ok'    => false,
        'error' => ['code' => $kind, 'message' => $detail],
    ]);
}

/** Только свои запросы: сравниваем origin с HTTP_HOST, включая порт. */
function fm_same_origin_ok(): bool
{
    $sfs = $_SERVER['HTTP_SEC_FETCH_SITE'] ?? '';
    if ($sfs !== '' && !in_array($sfs, ['same-origin', 'none'], true)) {
        return false;
    }
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '') {
        return true; // curl/скрипты без Origin
    }
    $p = parse_url($origin);
    if (!is_array($p) || !isset($p['host'])) {
        return false;
    }
    $oh = strtolower((string)$p['host']);
    $op = isset($p['port']) ? (int)$p['port'] : null;
    $h  = strtolower((string)($_SERVER['HTTP_HOST'] ?? ''));
    $hh = $h;
    $hp = null;
    if (preg_match('/^(.+):(\d+)$/', $h, $m)) {
        $hh = $m[1];
        $hp = (int)$m[2];
    }
    return $oh === $hh && ($op === $hp || ($op === null && $hp === null));
}

function fm_env(string $name): string
{
    $v = getenv($name);
    if (!is_string($v) || $v === '') {
        $v = $_SERVER[$name] ?? $_ENV[$name] ?? '';
    }
    return is_string($v) ? trim($v) : '';
}

function fm_key_file(): string
{
    return dirname(__DIR__, 2) . '/.fmkey'; // корень репозитория (вне web-root)
}

/** Есть ли настроенный ключ (без падения и без раскрытия значения). */
function fm_configured(): bool
{
    if (fm_env('CHEROVIK_FM_KEY') !== '') {
        return true;
    }
    $f = fm_key_file();
    if (!is_file($f) || !is_readable($f)) {
        return false;
    }
    $c = @file_get_contents($f);
    return is_string($c) && trim($c) !== '';
}

function fm_key(): string
{
    $k = fm_env('CHEROVIK_FM_KEY');
    if ($k !== '') {
        return $k;
    }
    $f = fm_key_file();
    if (!is_file($f)) {
        return '';
    }
    if (!is_readable($f)) {
        fm_fail(500, 'config', 'ключ .fmkey недоступен для PHP — проверь владельца/права файла (root:www-data 640)');
    }
    $c = @file_get_contents($f);
    if ($c === false) {
        fm_fail(500, 'config', 'ключ .fmkey недоступен для PHP — проверь владельца/права файла (root:www-data 640)');
    }
    $k = trim($c);
    if ($k === '' || preg_match('/[\\r\\n\\0]/', $k)) {
        fm_fail(500, 'config', 'ключ .fmkey пуст или содержит недопустимые символы');
    }
    return $k;
}

function fm_model(): string
{
    $m = fm_env('CHEROVIK_FM_MODEL');
    if ($m !== '' && preg_match('#^[A-Za-z0-9._/\-]+$#', $m) && strlen($m) <= 120) {
        return $m;
    }
    return FM_MODEL_DEFAULT;
}

function fm_endpoint(): string
{
    $u = fm_env('CHEROVIK_FM_ENDPOINT');
    if ($u !== '') {
        $p = parse_url($u);
        if (is_array($p) && isset($p['scheme'], $p['host'])
            && in_array(strtolower($p['scheme']), ['http', 'https'], true)) {
            return $u;
        }
    }
    return FM_ENDPOINT_DEFAULT;
}

/** Внятный текст ошибки из ответа Cloud.ru/OpenAI-совместимого API. */
function fm_upstream_detail(string $raw): string
{
    $j = json_decode($raw, true);
    if (is_array($j)) {
        if (isset($j['detail'])) {
            if (is_string($j['detail'])) {
                return $j['detail'];
            }
            if (is_array($j['detail'])) {
                $s = json_encode($j['detail'], JSON_UNESCAPED_UNICODE);
                return $s === false ? 'ошибка запроса' : $s;
            }
        }
        if (isset($j['error']['message']) && is_string($j['error']['message'])) {
            return $j['error']['message'];
        }
        if (isset($j['error']) && is_string($j['error'])) {
            return $j['error'];
        }
        if (isset($j['message']) && is_string($j['message'])) {
            return $j['message'];
        }
    }
    $t = trim($raw);
    if ($t === '') {
        return 'пустой ответ';
    }
    return function_exists('mb_substr')
        ? mb_substr($t, 0, 300, 'UTF-8')
        : substr($t, 0, 300);
}

/* ── Метод и проверки ─────────────────────────────────────────────────── */
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

if ($method === 'GET' || $method === 'HEAD') {
    if (!fm_same_origin_ok()) {
        fm_fail(403, 'origin', 'запрос с чужого origin');
    }
    fm_json(200, [
        'ok'         => true,
        'relay'      => 'fm',
        'configured' => fm_configured(),
        'model'      => fm_model(),
    ]);
}

if ($method !== 'POST') {
    fm_fail(405, 'bad_request', 'метод не поддерживается');
}
if (!fm_same_origin_ok()) {
    fm_fail(403, 'origin', 'запрос с чужого origin');
}
if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === ''
    && ($_SERVER['HTTP_ORIGIN'] ?? '') === '') {
    fm_fail(403, 'origin', 'POST без браузерных сигналов origin');
}

/* ── Разбор запроса ───────────────────────────────────────────────────── */
$raw = file_get_contents('php://input');
if ($raw === false || $raw === '') {
    fm_fail(400, 'bad_request', 'пустое тело запроса');
}
if (strlen($raw) > FM_MAX_BODY) {
    fm_fail(413, 'bad_request', 'запрос слишком большой');
}
$in = json_decode($raw, true);
if (!is_array($in)) {
    fm_fail(400, 'bad_request', 'некорректный JSON');
}
if (!isset($in['messages']) || !is_array($in['messages']) || count($in['messages']) === 0) {
    fm_fail(400, 'bad_request', 'нужен непустой массив messages');
}
if (count($in['messages']) > FM_MAX_MESSAGES) {
    fm_fail(400, 'bad_request', 'слишком много сообщений');
}

$messages = [];
$chars = 0;
foreach ($in['messages'] as $m) {
    if (!is_array($m)) {
        fm_fail(400, 'bad_request', 'сообщение должно быть объектом');
    }
    $role = isset($m['role']) ? $m['role'] : '';
    if (!in_array($role, ['system', 'user', 'assistant'], true)) {
        fm_fail(400, 'bad_request', 'недопустимая роль сообщения');
    }
    $content = isset($m['content']) ? $m['content'] : '';
    if (!is_string($content) || trim($content) === '') {
        fm_fail(400, 'bad_request', 'пустое содержимое сообщения');
    }
    $chars += strlen($content);
    if ($chars > FM_MAX_CHARS) {
        fm_fail(413, 'bad_request', 'текст запроса слишком большой');
    }
    $messages[] = ['role' => $role, 'content' => $content];
}

$temperature = 0.2;
if (isset($in['temperature']) && is_numeric($in['temperature'])) {
    $temperature = max(0.0, min(1.0, (float)$in['temperature']));
}
$maxTokens = 400;
if (isset($in['max_tokens']) && is_numeric($in['max_tokens'])) {
    $maxTokens = max(16, min(FM_MAX_TOKENS, (int)$in['max_tokens']));
}

$key = fm_key();
if ($key === '') {
    fm_fail(503, 'no_key', 'Ключ GigaChat не настроен на сервере (.fmkey)');
}

/* ── Запрос к Cloud.ru Foundation Models ──────────────────────────────── */
$model = fm_model();
$upBody = json_encode([
    'model'       => $model,
    'messages'    => $messages,
    'temperature' => $temperature,
    'max_tokens'  => $maxTokens,
    'stream'      => false,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if ($upBody === false) {
    fm_fail(500, 'internal', 'не удалось собрать запрос к модели');
}

$headers = implode("\r\n", [
    'Content-Type: application/json',
    'Accept: application/json',
    'Authorization: Bearer ' . $key,
    'User-Agent: Chernovik-FM-Relay/1.0',
]) . "\r\n";

$ctx = stream_context_create([
    'http' => [
        'method'          => 'POST',
        'header'          => $headers,
        'content'         => $upBody,
        'timeout'         => FM_TIMEOUT,
        'ignore_errors'   => true,
        'follow_location' => 0,
        'max_redirects'   => 1,
        'protocol_version'=> 1.1,
    ],
    'ssl' => [
        'verify_peer'      => true,
        'verify_peer_name' => true,
    ],
]);

@set_time_limit(FM_TIMEOUT + 10);
$fp = @fopen(fm_endpoint(), 'rb', false, $ctx);
if ($fp === false) {
    fm_fail(503, 'upstream', 'GigaChat недоступен: нет соединения с сервером модели');
}

$meta = stream_get_meta_data($fp);
$rawHeaders = isset($meta['wrapper_data']) && is_array($meta['wrapper_data'])
    ? $meta['wrapper_data'] : [];
$status = 0;
foreach ($rawHeaders as $h) {
    if (preg_match('#^HTTP/\S+\s+(\d{3})#', (string)$h, $m)) {
        $status = (int)$m[1];
    }
}
$rawResp = @stream_get_contents($fp);
fclose($fp);
if ($rawResp === false) {
    $rawResp = '';
}

if ($status !== 200) {
    $detail = fm_upstream_detail($rawResp);
    if ($status === 401 || $status === 403) {
        fm_fail(502, 'auth', 'GigaChat отклонил ключ (' . $status . '): ' . $detail);
    }
    if ($status === 429) {
        fm_fail(429, 'rate_limit', 'GigaChat просит подождать: ' . $detail);
    }
    if ($status >= 500 || $status === 0) {
        fm_fail(502, 'upstream', 'GigaChat временно недоступен (' . $status . '): ' . $detail);
    }
    fm_fail(502, 'upstream', 'GigaChat вернул ошибку ' . $status . ': ' . $detail);
}

$j = json_decode($rawResp, true);
if (!is_array($j)) {
    fm_fail(502, 'upstream', 'GigaChat вернул некорректный ответ');
}
$content = $j['choices'][0]['message']['content'] ?? null;
if (is_array($content)) {
    $parts = [];
    foreach ($content as $p) {
        if (is_array($p) && isset($p['text']) && is_string($p['text'])) {
            $parts[] = $p['text'];
        } elseif (is_string($p)) {
            $parts[] = $p;
        }
    }
    $content = implode('', $parts);
}
if (!is_string($content) || trim($content) === '') {
    fm_fail(502, 'upstream', 'GigaChat вернул пустой ответ: ' . fm_upstream_detail($rawResp));
}

http_response_code(200);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
echo json_encode([
    'ok'      => true,
    'content' => $content,
    'model'   => $model,
], JSON_UNESCAPED_UNICODE);
exit;
