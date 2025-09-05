const { spawn } = require('child_process');
const path = require('path');

console.log('🚀 Starting MERN Full Stack Development Environment...\n');

// Start the server
console.log('📡 Starting backend server...');
const server = spawn('npm', ['run', 'dev'], {
  cwd: path.join(__dirname, 'server'),
  stdio: 'inherit',
  shell: true
});

// Wait a bit for server to start, then start client
setTimeout(() => {
  console.log('\n🌐 Starting frontend client...');
  const client = spawn('npm', ['start'], {
    cwd: path.join(__dirname, 'client'),
    stdio: 'inherit',
    shell: true
  });

  client.on('error', (err) => {
    console.error('Client error:', err);
  });
}, 3000);

server.on('error', (err) => {
  console.error('Server error:', err);
});

// Handle cleanup
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down development environment...');
  server.kill();
  process.exit();
});