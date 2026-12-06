import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const scriptsDirectory = path.dirname(scriptPath);
const frontendDirectory = path.resolve(scriptsDirectory, '..');
const projectDirectory = path.resolve(frontendDirectory, '..');

const localPython = process.platform === 'win32'
  ? path.join(projectDirectory, '.venv', 'Scripts', 'python.exe')
  : path.join(projectDirectory, '.venv', 'bin', 'python');

let pythonCommand = process.env.PYTHON_EXECUTABLE?.trim();
let pythonPrefixArgs = [];

if (!pythonCommand && existsSync(localPython)) {
  pythonCommand = localPython;
} else if (!pythonCommand && process.platform === 'win32') {
  pythonCommand = 'py';
  pythonPrefixArgs = ['-3'];
  console.warn('Project .venv not found; using system Python. Run setup.ps1 first for project dependencies.');
} else if (!pythonCommand) {
  pythonCommand = 'python3';
  console.warn('Project .venv not found; using system Python. Create .venv and install requirements first.');
}

const children = [];
const finishedChildren = new Set();
let pendingChildren = 0;
let stopping = false;
let exitCode = 0;

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  for (const child of children) {
    if (!finishedChildren.has(child)) child.kill();
  }
  if (pendingChildren === 0) process.exitCode = exitCode;
}

function markFinished(child, code, description) {
  if (finishedChildren.has(child)) return;
  finishedChildren.add(child);
  pendingChildren -= 1;

  if (!stopping) {
    console.error(`${description} stopped${code === 0 ? '' : ` with exit code ${code ?? 'unknown'}`}.`);
    stopAll(code ?? 1);
  }

  if (stopping && pendingChildren === 0) process.exitCode = exitCode;
}

function launch(command, args, options, description) {
  const child = spawn(command, args, {
    ...options,
    stdio: 'inherit',
    windowsHide: true,
  });
  children.push(child);
  pendingChildren += 1;
  child.once('error', (error) => {
    console.error(`Could not start ${description}: ${error.message}`);
    markFinished(child, 1, description);
  });
  child.once('exit', (code) => markFinished(child, code, description));
  return child;
}

process.once('SIGINT', () => stopAll(130));
process.once('SIGTERM', () => stopAll(143));

async function isPythonApiAlreadyRunning() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1200);
  try {
    const response = await fetch('http://127.0.0.1:8000/openapi.json', {
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

if (await isPythonApiAlreadyRunning()) {
  console.log('Python API already running at http://127.0.0.1:8000; reusing it.');
} else {
  console.log('Starting Python API at http://127.0.0.1:8000');
  launch(
    pythonCommand,
    [...pythonPrefixArgs, '-m', 'uvicorn', 'api:app', '--host', '127.0.0.1', '--port', '8000'],
    { cwd: projectDirectory, env: { ...process.env, PYTHONUNBUFFERED: '1' } },
    'Python API',
  );
}

console.log('Starting frontend at http://localhost:3000');
launch(
  process.execPath,
  ['--import', 'tsx', 'server.ts'],
  { cwd: frontendDirectory, env: process.env },
  'Frontend server',
);
