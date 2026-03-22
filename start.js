/**
 * Pratyaksh Smart Launcher
 * Starts the backend + Cloudflare tunnel and auto-prints the public URL.
 * Run with: node start.js
 */
const { spawn, exec } = require('child_process');
const fs = require('fs');
const path = require('path');

console.log('\n🚀 PRATYAKSH BACKEND LAUNCHER');
console.log('================================\n');

// Start backend server
const server = spawn('node', ['index.js'], {
    stdio: ['pipe', 'pipe', 'pipe']
});

server.stdout.on('data', d => process.stdout.write(`[SERVER] ${d}`));
server.stderr.on('data', d => process.stderr.write(`[SERVER] ${d}`));

console.log('✅ Backend server starting on port 3000...');
console.log('⏳ Starting Cloudflare tunnel...\n');

// Wait 2s then start tunnel
setTimeout(() => {
    const tunnel = spawn('cloudflared', [
        'tunnel', '--url', 'http://localhost:3000', '--no-autoupdate'
    ], { stdio: ['pipe', 'pipe', 'pipe'] });

    let urlFound = false;

    const handleOutput = (data) => {
        const text = data.toString();
        // Extract the trycloudflare.com URL
        const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
        if (match && !urlFound) {
            urlFound = true;
            const publicUrl = match[0];
            console.log('\n');
            console.log('╔══════════════════════════════════════════════════════════╗');
            console.log('║         🌐 YOUR PUBLIC SERVER URL IS READY!             ║');
            console.log('╠══════════════════════════════════════════════════════════╣');
            console.log(`║  ${publicUrl.padEnd(56)} ║`);
            console.log('╚══════════════════════════════════════════════════════════╝');
            console.log('\n📱 How to use this URL:');
            console.log('   Open Constants.kt in Android Studio and set:');
            console.log(`   const val API_SERVER_URL = "${publicUrl}"\n`);
            console.log('⚠️  IMPORTANT: Keep this terminal open while using the app!');
            console.log('   The URL changes each time you restart the tunnel.\n');

            // Try to auto-update Constants.kt
            const constantsPath = path.join(__dirname, '..', 'app', 'src', 'main', 'java', 'com', 'pratyaksh', 'app', 'Constants.kt');
            if (fs.existsSync(constantsPath)) {
                let content = fs.readFileSync(constantsPath, 'utf8');
                content = content.replace(
                    /const val API_SERVER_URL = ".*?"/,
                    `const val API_SERVER_URL = "${publicUrl}"`
                );
                fs.writeFileSync(constantsPath, content);
                console.log('✅ AUTO-UPDATED Constants.kt with the new URL!');
                console.log('   Rebuild the app in Android Studio to apply changes.\n');
            }
        }
    };

    tunnel.stdout.on('data', handleOutput);
    tunnel.stderr.on('data', handleOutput);

    tunnel.on('error', (err) => {
        console.error('❌ Tunnel error:', err.message);
        console.log('   Make sure cloudflared is installed: winget install Cloudflare.cloudflared');
    });

}, 2000);

process.on('SIGINT', () => {
    console.log('\n👋 Shutting down...');
    process.exit(0);
});
