<?php
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

$method = $_SERVER['REQUEST_METHOD'];
$route = isset($_GET['route']) ? $_GET['route'] : '';

$db_file = 'db.json';
$updates_file = 'updates.json';
$settings_file = 'settings.json';

// Utility functions
function get_data($file) {
    if (!file_exists($file)) {
        file_put_contents($file, json_encode([]));
    }
    return json_decode(file_get_contents($file), true);
}

function save_data($file, $data) {
    file_put_contents($file, json_encode($data, JSON_PRETTY_PRINT));
}

function get_settings($file) {
    if (!file_exists($file)) {
        file_put_contents($file, json_encode(['appLogo' => '']));
    }
    return json_decode(file_get_contents($file), true);
}

// Routing logic
if ($route === 'meetings') {
    if ($method === 'GET') {
        echo json_encode(get_data($db_file));
    } elseif ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);
        if (!isset($input['meeting_id'])) {
            http_response_code(400);
            echo json_encode(['error' => 'meeting_id is required']);
            exit;
        }
        $meetings = get_data($db_file);
        $id = count($meetings) > 0 ? max(array_column($meetings, 'id')) + 1 : 1;
        $newMeeting = [
            'id' => $id,
            'meeting_id' => $input['meeting_id'],
            'created_at' => date('c')
        ];
        array_unshift($meetings, $newMeeting);
        save_data($db_file, $meetings);
        echo json_encode($newMeeting);
    }
} elseif ($route === 'updates') {
    if ($method === 'GET') {
        echo json_encode(get_data($updates_file));
    } elseif ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);
        $updates = get_data($updates_file);
        $id = count($updates) > 0 ? max(array_column($updates, 'id')) + 1 : 1;
        $newUpdate = [
            'id' => $id,
            'title' => $input['title'] ?? '',
            'info' => $input['info'] ?? '',
            'imageUrl' => $input['imageUrl'] ?? '',
            'created_at' => date('c')
        ];
        array_unshift($updates, $newUpdate);
        save_data($updates_file, $updates);
        echo json_encode($newUpdate);
    }
} elseif (preg_match('/^updates\/(\d+)$/', $route, $matches)) {
    if ($method === 'DELETE') {
        $id = $matches[1];
        $updates = get_data($updates_file);
        $updates = array_filter($updates, function($u) use ($id) {
            return $u['id'] != $id;
        });
        save_data($updates_file, array_values($updates));
        echo json_encode(['success' => true]);
    }
} elseif ($route === 'settings') {
    if ($method === 'GET') {
        echo json_encode(get_settings($settings_file));
    } elseif ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);
        $settings = get_settings($settings_file);
        $settings['appLogo'] = $input['appLogo'] ?? '';
        save_data($settings_file, $settings);
        echo json_encode($settings);
    }
} else {
    http_response_code(404);
    echo json_encode(['error' => 'Route not found']);
}
?>
