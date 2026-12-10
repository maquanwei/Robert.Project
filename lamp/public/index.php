<?php
declare(strict_types=1);
require __DIR__ . '/../src/events.php';
session_start(['cookie_httponly' => true, 'cookie_samesite' => 'Lax', 'cookie_secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off', 'use_strict_mode' => true]);
header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-store');
header("Content-Security-Policy: default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
header('X-Content-Type-Options: nosniff');
$_SESSION['csrf'] ??= bin2hex(random_bytes(32));
$csrf = $_SESSION['csrf'];
try {
    $db = connect();
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $token = $_POST['csrf'] ?? '';
        if (!is_string($token) || !hash_equals($csrf, $token)) {
            http_response_code(403);
            exit('请求验证失败，请刷新页面后重试。');
        }
        $action = $_POST['action'] ?? '';
        if ($action === 'create') {
            $id = createEvent($db);
            header('Location: /?id=' . $id, true, 303);
            exit;
        }
        if ($action === 'delete') {
            $id = filter_var($_POST['id'] ?? '', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($id !== false) {
                deleteEvent($db, $id);
                header('Location: /', true, 303);
                exit;
            }
        }
        http_response_code(400);
        exit('无效的操作。');
    }
    $events = listEvents($db);
    $selected = null;
    $id = filter_var($_GET['id'] ?? '', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    foreach ($events as $event) {
        if ($id !== false && (int)$event['id'] === $id) { $selected = $event; break; }
    }
    if ($id !== false && $selected === null) { http_response_code(404); }
} catch (Throwable $e) {
    error_log('CloudSync: ' . $e::class);
    http_response_code(503);
    exit('数据库暂不可用，请稍后重试。');
}
?>
<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CloudSync · 事件记录</title><link rel="stylesheet" href="/style.css"></head>
<body>
<header><div class="brand"><span class="mark">C</span><div><strong>CloudSync</strong><small>事件记录 / EVENTS</small></div></div><span class="status">● 数据库已连接</span></header>
<main>
  <section class="intro"><div><p class="eyebrow">WORKSPACE / 01</p><h1>事件记录</h1><p>记录此刻，查看已保存的时间戳。</p></div><form method="post"><input type="hidden" name="csrf" value="<?=escape($csrf)?>"><button name="action" value="create" class="primary">＋ 新建事件</button></form></section>
  <div class="grid">
    <section class="panel"><div class="panel-title"><h2>全部事件</h2><span><?=count($events)?> 条记录</span></div>
    <?php if (!$events): ?><p class="empty">暂无事件。点击「新建事件」开始记录。</p><?php endif; ?>
    <ul class="events">
    <?php foreach ($events as $event): ?><li><a href="/?id=<?=escape($event['id'])?>" <?=($selected && $selected['id']===$event['id'])?'aria-current="page"':''?>><span class="dot"></span><span><strong>事件 #<?=escape($event['id'])?></strong><small><?=escape(substr($event['created_at'],0,19))?> UTC</small></span><span class="arrow">›</span></a></li><?php endforeach; ?>
    </ul></section>
    <section class="panel detail"><div class="panel-title"><h2>事件详情</h2><span>DETAILS</span></div>
    <?php if ($selected): ?><div class="content"><p class="eyebrow">EVENT #<?=escape($selected['id'])?></p><h2><?=escape(substr($selected['created_at'],0,10))?></h2><p class="time"><?=escape(substr($selected['created_at'],11,8))?> <small>UTC</small></p><dl><dt>记录编号</dt><dd><?=escape($selected['id'])?></dd><dt>完整时间戳</dt><dd><?=escape($selected['created_at'])?> UTC</dd></dl><form method="post"><input type="hidden" name="csrf" value="<?=escape($csrf)?>"><input type="hidden" name="id" value="<?=escape($selected['id'])?>"><button class="danger" name="action" value="delete">删除事件</button></form></div>
    <?php else: ?><div class="empty detail-empty"><span class="empty-icon">◷</span><h3><?=$id !== false ? '事件不存在' : '选择一条事件'?></h3><p>从左侧列表查看事件的完整时间戳。</p></div><?php endif; ?>
    </section>
  </div>
</main><footer>CloudSync · LAMP 版本 <span>所有时间均为 UTC</span></footer></body></html>
