<?php
declare(strict_types=1);

function connect(): PDO {
    $host = getenv('DB_HOST') ?: '127.0.0.1';
    $name = getenv('DB_NAME') ?: 'cloudsync';
    $user = getenv('DB_USER') ?: 'cloudsync';
    $password = getenv('DB_PASSWORD');
    if ($password === false || $password === '') {
        throw new RuntimeException('Database password not configured');
    }
    $pdo = new PDO("mysql:host=$host;dbname=$name;charset=utf8mb4", $user, $password, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec("SET time_zone = '+00:00'");
    return $pdo;
}

function listEvents(PDO $db): array {
    return $db->query('SELECT id, created_at FROM events ORDER BY created_at DESC, id DESC')->fetchAll();
}

function createEvent(PDO $db): string {
    $db->exec('INSERT INTO events (created_at) VALUES (UTC_TIMESTAMP(6))');
    return $db->lastInsertId();
}

function deleteEvent(PDO $db, int $id): void {
    $stmt = $db->prepare('DELETE FROM events WHERE id = ?');
    $stmt->execute([$id]);
}

function escape(string|int $value): string {
    return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
