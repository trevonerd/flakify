#!/usr/bin/env node
const { spawn } = require('child_process');

/**
 * Flakify - Unmask flaky tests with style
 * 
 * A powerful CLI tool to detect flaky tests by running them multiple times
 * with real-time progress tracking and detailed failure analysis.
 * 
 * Features:
 * - Sequential (default) or parallel test execution
 * - Real-time stats updates (files/tests completed) without showing raw test output
 * - Clean auto-clearing terminal UI with animated spinners
 * - Comprehensive summary with success rates and timing
 * - Detailed failure reporting with test name, file path, and line number
 * - Smart flakiness detection (distinguishes flaky vs consistent failures)
 * - Support for Vitest, Jest, Storybook test runner, and most standard test runners
 * 
 * Usage:
 *   flakify "<command>" <times> [--parallel]
 * 
 * Examples:
 *   flakify "yarn test" 10
 *   flakify "yarn test:storybook" 5 --parallel
 *   flakify "npm run test:unit" 20
 * 
 * @author Marco Trevisani <marco.trevisani81@gmail.com>
 * @license MIT
 * @version 1.0.0
 */

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const COLORS = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
};

/**
 * Strip ANSI color codes from string
 * @param {string} str - Input string with ANSI codes
 * @returns {string} Clean string without color codes
 */
function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, '');
}

/**
 * Count completed test files in real-time
 * Parses test output as it streams to extract progress stats
 * 
 * @param {string} output - Accumulated test output
 * @returns {Object|null} Stats object with files/tests counts, or null if no data
 */
function countCompletedTests(output) {
  if (!output) return null;
  
  const clean = stripAnsi(output);
  const lines = clean.split('\n');
  
  let passed = 0;
  let failed = 0;
  let totalTests = 0;
  let passedTests = 0;
  
  for (const line of lines) {
    const trimmed = line.trim();
    
    // Vitest pattern: "✓ storybook (chromium) path/to/file.stories.tsx (4 tests) 613ms"
    if (trimmed.match(/^✓\s+storybook\s+\(chromium\)/)) {
      passed++;
      // Extract test count if present
      const testCountMatch = trimmed.match(/\((\d+)\s+tests?\)/);
      if (testCountMatch) {
        passedTests += parseInt(testCountMatch[1]);
        totalTests += parseInt(testCountMatch[1]);
      }
    }
    // Vitest fail pattern: "❯ storybook (chromium) path/to/file.stories.tsx"
    else if (trimmed.match(/^❯\s+storybook\s+\(chromium\)/)) {
      // Running - don't count yet
    }
    // Fail pattern with FAIL prefix
    else if (trimmed.match(/^FAIL\s+storybook\s+\(chromium\)/)) {
      failed++;
    }
    // Jest patterns (fallback)
    else if (trimmed.match(/^PASS\s+/)) passed++;
    else if (trimmed.match(/^FAIL\s+/)) failed++;
  }
  
  const total = passed + failed;
  if (total === 0) return null;
  
  const result = {
    files: { passed, failed, total }
  };
  
  if (totalTests > 0) {
    result.tests = {
      passed: passedTests,
      failed: 0,
      total: totalTests
    };
  }
  
  return result;
}

/**
 * Parse final summary statistics from test output
 * Handles both Jest and Vitest output formats
 * 
 * @param {string} output - Complete test output
 * @returns {Object|null} Stats object with files/tests breakdown, or null if not found
 */
function parseFinalSummary(output) {
  if (!output) return null;
  
  const clean = stripAnsi(output);
  let stats = {};
  
  // Jest format: "Test Suites: 2 failed, 145 passed, 147 total"
  let match = clean.match(/Test Suites:\s+(?:(\d+)\s+failed[,\s]+)?(\d+)\s+passed[,\s]+(\d+)\s+total/i);
  if (match) {
    stats.files = {
      failed: parseInt(match[1] || 0),
      passed: parseInt(match[2]),
      total: parseInt(match[3])
    };
  }
  
  // Jest format: "Tests: 5 skipped, 10 failed, 545 passed, 560 total"
  match = clean.match(/Tests:\s+(?:(\d+)\s+skipped[,\s]+)?(?:(\d+)\s+failed[,\s]+)?(\d+)\s+passed[,\s]+(\d+)\s+total/i);
  if (match) {
    stats.tests = {
      failed: parseInt(match[2] || 0),
      passed: parseInt(match[3]),
      total: parseInt(match[4])
    };
  }
  
  // Vitest format: "Test Files  2 failed | 134 passed (136)"
  if (!stats.files) {
    match = clean.match(/Test Files\s+(?:(\d+)\s+failed\s*\|\s*)?(\d+)\s+passed\s*\((\d+)\)/i);
    if (match) {
      stats.files = {
        failed: parseInt(match[1] || 0),
        passed: parseInt(match[2]),
        total: parseInt(match[3])
      };
    }
  }
  
  // Vitest format: "Tests  5 failed | 346 passed (351)"
  if (!stats.tests) {
    match = clean.match(/Tests\s+(?:(\d+)\s+failed\s*\|\s*)?(\d+)\s+passed\s*\((\d+)\)/i);
    if (match) {
      stats.tests = {
        failed: parseInt(match[1] || 0),
        passed: parseInt(match[2]),
        total: parseInt(match[3])
      };
    }
  }
  
  // Vitest alternative format: "Test Files 88 passed (136)"
  if (!stats.files) {
    match = clean.match(/Test Files\s+(\d+)\s+passed\s+\((\d+)\)/i);
    if (match) {
      stats.files = {
        failed: parseInt(match[2]) - parseInt(match[1]),
        passed: parseInt(match[1]),
        total: parseInt(match[2])
      };
    }
  }
  
  // Vitest alternative format: "Tests 297 passed (305)"
  if (!stats.tests) {
    match = clean.match(/Tests\s+(\d+)\s+passed\s+\((\d+)\)/i);
    if (match) {
      stats.tests = {
        failed: parseInt(match[2]) - parseInt(match[1]),
        passed: parseInt(match[1]),
        total: parseInt(match[2])
      };
    }
  }
  
  return Object.keys(stats).length > 0 ? stats : null;
}

/**
 * Extract test failures from output with detailed information
 * Supports Jest, Vitest, and Storybook test runner formats
 * 
 * @param {string} output - Complete test output
 * @returns {Array<Object>} Array of failure objects with test name, file, and line number
 */
function extractFailures(output) {
  if (!output) return [];
  
  const failures = [];
  const clean = stripAnsi(output);
  const lines = clean.split('\n');
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    // ==================== VITEST/STORYBOOK PATTERNS ====================
    
    // Storybook test runner pattern: "FAIL storybook (chromium)  path/to/file.stories.tsx > Story Name"
    let match = line.match(/FAIL\s+storybook\s+\([^)]+\)\s+(.+\.(stories|test|spec)\.[jt]sx?)\s+>\s+(.+)/);
    if (match) {
      const testName = match[3].trim();
      const filePath = match[1].trim();
      let lineNum = '0';
      
      // Look for line number in following lines (stack trace)
      for (let j = i + 1; j < Math.min(lines.length, i + 40); j++) {
        const lineMatch = lines[j].match(/(\S+\.(stories|test|spec)\.[jt]sx?):(\d+):(\d+)/);
        if (lineMatch) {
          // Check if filename matches
          const foundFile = lineMatch[1];
          const foundLine = lineMatch[3];
          if (foundFile.includes(filePath.split('/').pop().replace('.tsx', '').replace('.ts', ''))) {
            lineNum = foundLine;
            break;
          }
        }
      }
      
      failures.push({
        test: testName,
        file: filePath,
        line: lineNum
      });
      continue;
    }
    
    // Vitest stack trace: "❯ src/Button.test.ts:42:28"
    match = line.match(/[❯►]\s+(.+\.(test|spec|stories)\.[jt]sx?):(\d+):(\d+)/);
    if (match) {
      let testName = 'Unknown test';
      
      // Search backward for test name
      for (let j = i - 1; j >= Math.max(0, i - 20); j--) {
        const prev = lines[j].trim();
        // Look for test description lines - Vitest shows test name before stack
        if (prev && prev.length > 5 && !prev.match(/^[❯✗×✓►\s]+$/) && !prev.match(/^at\s/) && !prev.match(/Error:/)) {
          testName = prev
            .replace(/^[❯✗×✓►\s›]+/, '')
            .replace(/^(it|test|describe)\(['"`]/, '')
            .replace(/['"`].*$/, '')
            .replace(/^FAIL\s+storybook\s+\([^)]+\)\s+/, '')
            .replace(/^FAIL\s+/, '')
            .trim();
          if (testName.length > 3 && !testName.includes('(') && !testName.startsWith('Expected') && !testName.startsWith('Received')) {
            break;
          }
        }
      }
      
      failures.push({
        test: testName,
        file: match[1],
        line: match[3]
      });
      continue;
    }
    
    // ==================== JEST PATTERNS ====================
    
    // Jest format: "● Suite name › test name"
    match = line.match(/●\s+(.+?)\s+›\s+(.+)/);
    if (match) {
      let filePath = 'unknown';
      let lineNum = '0';
      
      // Search forward for stack trace
      for (let j = i + 1; j < Math.min(lines.length, i + 30); j++) {
        const stackMatch = lines[j].match(/at\s+(?:Object\.|.+?\s+\()?(.+\.(test|spec|stories)\.[jt]sx?):(\d+):\d+/);
        if (stackMatch) {
          filePath = stackMatch[1];
          lineNum = stackMatch[3];
          break;
        }
      }
      
      failures.push({
        test: `${match[1]} › ${match[2]}`,
        file: filePath,
        line: lineNum
      });
      continue;
    }
    
    // Jest FAIL line: "FAIL  src/components/Button.test.tsx"
    if (line.match(/^FAIL\s+\S+\.(test|spec)\.[jt]sx?$/)) {
      // Look ahead for test names
      for (let j = i + 1; j < Math.min(lines.length, i + 50); j++) {
        const testMatch = lines[j].match(/●\s+(.+)/);
        if (testMatch) {
          // Already handled by previous pattern
          break;
        }
      }
    }
    
    // ==================== GENERIC ERROR PATTERNS ====================
    
    // Generic error pattern with expect() - last resort
    if (line.includes('expect(') && line.includes('to') && line.match(/to(Be|Have|Equal|Contain|Match)/)) {
      let testName = 'Test assertion failed';
      let filePath = 'unknown';
      let lineNum = '0';
      
      // Look backward for test name
      for (let j = i - 1; j >= Math.max(0, i - 20); j--) {
        const prev = lines[j].trim();
        
        // Storybook pattern
        if (prev.match(/^(FAIL|✗|❯)/)) {
          const nameMatch = prev.match(/>\s+(.+)$/);
          if (nameMatch) {
            testName = nameMatch[1].trim();
          }
        }
        
        // Jest pattern
        if (prev.match(/^●/)) {
          testName = prev.replace(/^●\s+/, '').trim();
        }
        
        // Look for file:line
        const fileMatch = lines[j].match(/(.+\.(test|spec|stories)\.[jt]sx?):(\d+):(\d+)/);
        if (fileMatch) {
          filePath = fileMatch[1];
          lineNum = fileMatch[3];
          break;
        }
      }
      
      // Only add if we haven't already captured this failure
      const isDuplicate = failures.some(f => 
        f.file === filePath && f.line === lineNum && f.test === testName
      );
      
      if (!isDuplicate && filePath !== 'unknown') {
        failures.push({
          test: testName,
          file: filePath,
          line: lineNum
        });
      }
    }
  }
  
  // Deduplicate failures
  const unique = [];
  const seen = new Set();
  
  for (const f of failures) {
    const key = `${f.test}@${f.file}:${f.line}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(f);
    }
  }
  
  return unique;
}

/**
 * Format stats for compact display
 * 
 * @param {Object} stats - Stats object with files/tests counts
 * @returns {string} Formatted string like "[136/136 files] [351/351 tests]"
 */
function formatStats(stats) {
  if (!stats) return '';
  
  const parts = [];
  
  if (stats.files) {
    const { passed, failed, total } = stats.files;
    const fileColor = failed > 0 ? COLORS.red : COLORS.green;
    parts.push(`${fileColor}${passed}${failed > 0 ? `/${total}` : `/${total}`} files${COLORS.reset}`);
  }
  
  if (stats.tests) {
    const { passed, failed, total } = stats.tests;
    const testColor = failed > 0 ? COLORS.red : COLORS.green;
    parts.push(`${testColor}${passed}${failed > 0 ? `/${total}` : `/${total}`} tests${COLORS.reset}`);
  }
  
  return parts.length > 0 ? ` ${COLORS.dim}[${COLORS.reset}${parts.join(' ')}${COLORS.dim}]${COLORS.reset}` : '';
}

/**
 * Render terminal UI with clean display
 * Clears screen and shows header with compact status lines
 * 
 * @param {Array} executions - Array of execution objects
 * @param {string} command - Command being executed
 * @param {boolean} isParallel - Whether running in parallel mode
 */
function render(executions, command, isParallel) {
  console.clear();
  
  // Header
  console.log(`${COLORS.bright}${COLORS.magenta}╔═══════════════════════════════════════════════════════════╗${COLORS.reset}`);
  console.log(`${COLORS.bright}${COLORS.magenta}║${COLORS.reset}  ${COLORS.bright}${COLORS.magenta}⚡ Flakify${COLORS.reset} - Unmask Flaky Tests.                         ${COLORS.bright}${COLORS.magenta}║${COLORS.reset}`);
  console.log(`${COLORS.bright}${COLORS.magenta}╚═══════════════════════════════════════════════════════════╝${COLORS.reset}\n`);
  console.log(`${COLORS.dim}Command:${COLORS.reset} ${COLORS.yellow}${command}${COLORS.reset}`);
  console.log(`${COLORS.dim}Runs:${COLORS.reset} ${executions.length}`);
  console.log(`${COLORS.dim}Mode:${COLORS.reset} ${isParallel ? `${COLORS.magenta}⚡ Parallel${COLORS.reset}` : `${COLORS.blue}→ Sequential${COLORS.reset}`}\n`);

  // Compact status lines
  executions.forEach((exec, i) => {
    let symbol = SPINNER_FRAMES[exec.spinnerFrame % SPINNER_FRAMES.length];
    let color = COLORS.cyan;
    let status = 'Running';
    let info = '';

    if (exec.status === 'success') {
      symbol = '✓';
      color = COLORS.green;
      status = 'Passed';
      if (exec.finalStats) {
        info = formatStats(exec.finalStats);
      }
      if (exec.duration) {
        info += ` ${COLORS.dim}${exec.duration.toFixed(1)}s${COLORS.reset}`;
      }
    } else if (exec.status === 'failure') {
      symbol = '✗';
      color = COLORS.red;
      status = 'Failed';
      if (exec.finalStats) {
        info = formatStats(exec.finalStats);
      }
      if (exec.duration) {
        info += ` ${COLORS.dim}${exec.duration.toFixed(1)}s${COLORS.reset}`;
      }
    } else if (exec.status === 'pending') {
      symbol = '○';
      color = COLORS.dim;
      status = 'Pending';
    } else if (exec.status === 'running') {
      if (exec.startTime) {
        const elapsed = ((Date.now() - exec.startTime) / 1000).toFixed(1);
        info = ` ${COLORS.dim}${elapsed}s${COLORS.reset}`;
      }
      if (exec.liveStats) {
        info = formatStats(exec.liveStats) + info;
      }
    }

    console.log(`  ${color}${symbol}${COLORS.reset} Run #${i + 1}: ${color}${status}${COLORS.reset}${info}`);
  });
}

/**
 * Display final summary with detailed failure analysis
 * Shows success rate, identifies flaky tests, and provides debug commands
 * 
 * @param {Array} executions - Array of execution objects with results
 * @param {number} duration - Total duration in seconds
 */
function displaySummary(executions, duration) {
  const passed = executions.filter(e => e.status === 'success').length;
  const failed = executions.filter(e => e.status === 'failure').length;
  const successRate = ((passed / executions.length) * 100).toFixed(2);
  const isFlaky = passed > 0 && failed > 0;

  console.log(`\n${COLORS.bright}${COLORS.magenta}╔═══════════════════════════════════════════════════════════╗${COLORS.reset}`);
  console.log(`${COLORS.bright}${COLORS.magenta}║${COLORS.reset}  ${COLORS.bright}Summary${COLORS.reset}                                                  ${COLORS.bright}${COLORS.magenta}║${COLORS.reset}`);
  console.log(`${COLORS.bright}${COLORS.magenta}╚═══════════════════════════════════════════════════════════╝${COLORS.reset}\n`);
  
  console.log(`  ${COLORS.green}✓ Passed:${COLORS.reset}       ${COLORS.bright}${passed}${COLORS.reset}/${executions.length}`);
  console.log(`  ${COLORS.red}✗ Failed:${COLORS.reset}       ${COLORS.bright}${failed}${COLORS.reset}/${executions.length}`);
  console.log(`  ${COLORS.yellow}◈ Success Rate:${COLORS.reset} ${COLORS.bright}${successRate}%${COLORS.reset}`);
  console.log(`  ${COLORS.dim}⏱  Duration:${COLORS.reset}     ${duration.toFixed(2)}s\n`);

  if (isFlaky) {
    console.log(`${COLORS.red}${COLORS.bright}🔥 FLAKY TEST DETECTED!${COLORS.reset}\n`);
  } else if (failed > 0) {
    console.log(`${COLORS.red}${COLORS.bright}✗ All runs failed - consistent issue${COLORS.reset}\n`);
  } else {
    console.log(`${COLORS.green}${COLORS.bright}✓ Rock solid! No flakiness detected.${COLORS.reset}\n`);
    return;
  }

  // Show failures per run - COMPACT FORMAT
  const failedRuns = executions.filter(e => e.status === 'failure');
  
  if (failedRuns.length === 0) return;

  console.log(`${COLORS.bright}${COLORS.red}Failed Tests:${COLORS.reset}\n`);
  
  failedRuns.forEach(exec => {
    const runNum = executions.indexOf(exec) + 1;
    
    if (!exec.failures || exec.failures.length === 0) {
      console.log(`${COLORS.red}✗ Run #${runNum}:${COLORS.reset} ${COLORS.dim}Could not parse test details (exit code: ${exec.exitCode})${COLORS.reset}\n`);
    } else {
      exec.failures.forEach((f, idx) => {
        if (idx === 0) {
          // First failure shows run number
          console.log(`${COLORS.red}✗ Run #${runNum}:${COLORS.reset} ${COLORS.bright}${f.test}${COLORS.reset}`);
        } else {
          // Additional failures in same run
          console.log(`           ${COLORS.bright}${f.test}${COLORS.reset}`);
        }
        console.log(`           ${COLORS.dim}${f.file}${f.line !== '0' ? `:${f.line}` : ''}${COLORS.reset}`);
      });
      console.log('');
    }
  });
  
  // Show unique failures with run numbers (only if flaky)
  if (isFlaky) {
    const allFailures = new Map();
    failedRuns.forEach(exec => {
      const runNum = executions.indexOf(exec) + 1;
      if (exec.failures) {
        exec.failures.forEach(f => {
          const key = `${f.test}@${f.file}:${f.line}`;
          if (!allFailures.has(key)) {
            allFailures.set(key, { ...f, runs: [] });
          }
          allFailures.get(key).runs.push(runNum);
        });
      }
    });
    
    if (allFailures.size > 0) {
      console.log(`${COLORS.bright}${COLORS.yellow}Flaky Tests Summary:${COLORS.reset}\n`);
      allFailures.forEach(f => {
        const flakiness = ((f.runs.length / executions.length) * 100).toFixed(0);
        console.log(`  ${COLORS.red}✗${COLORS.reset} ${COLORS.bright}${f.test}${COLORS.reset}`);
        console.log(`    ${COLORS.dim}File:${COLORS.reset} ${f.file}${f.line !== '0' ? `:${f.line}` : ''}`);
        console.log(`    ${COLORS.dim}Failed in:${COLORS.reset} Run(s) ${f.runs.join(', ')} ${COLORS.dim}(${flakiness}% failure rate)${COLORS.reset}\n`);
      });
      
      const first = Array.from(allFailures.values())[0];
      console.log(`${COLORS.yellow}💡 Debug this flaky test:${COLORS.reset}`);
      console.log(`   ${COLORS.cyan}yarn test ${first.file}${COLORS.reset}\n`);
    }
  } else if (failed > 0) {
    // Consistent failures - show how to debug
    const firstFailure = failedRuns[0].failures?.[0];
    if (firstFailure) {
      console.log(`${COLORS.yellow}💡 Debug this test:${COLORS.reset}`);
      console.log(`   ${COLORS.cyan}yarn test ${firstFailure.file}${COLORS.reset}\n`);
    }
  }
}

/**
 * Execute test command and capture output
 * Runs command, parses stats in real-time, and extracts failures
 * 
 * @param {string} command - Shell command to execute
 * @param {number} index - Index in executions array
 * @param {Array} executions - Shared executions array
 * @param {boolean} isParallel - Whether running in parallel mode
 * @returns {Promise<void>}
 */
function executeCommand(command, index, executions, isParallel) {
  return new Promise(resolve => {
    executions[index].startTime = Date.now();
    
    // Pipe all output - we capture but DON'T display test output
    // Use unbuffered output for real-time stats
    const child = spawn('/bin/bash', ['-c', command], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { 
        ...process.env, 
        FORCE_COLOR: '1',
        // Disable line buffering for real-time output
        NODE_NO_WARNINGS: '1'
      }
    });

    let stdout = '';
    let stderr = '';
    
    // Set encoding to get strings immediately
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', chunk => {
      stdout += chunk;
      
      // Parse on every chunk for real-time updates
      const combined = stdout + stderr;
      const liveStats = countCompletedTests(combined);
      if (liveStats) {
        executions[index].liveStats = liveStats;
      }
      
      // Also try to parse test count from summary lines
      const summaryMatch = combined.match(/Test Files\s+(\d+)\s+passed\s+\((\d+)\)/i);
      if (summaryMatch) {
        executions[index].liveStats = {
          files: { 
            passed: parseInt(summaryMatch[1]), 
            failed: 0, 
            total: parseInt(summaryMatch[2]) 
          }
        };
      }
      
      const testsMatch = combined.match(/Tests\s+(\d+)\s+passed\s+\((\d+)\)/i);
      if (testsMatch && executions[index].liveStats) {
        executions[index].liveStats.tests = {
          passed: parseInt(testsMatch[1]),
          failed: 0,
          total: parseInt(testsMatch[2])
        };
      }
    });

    child.stderr.on('data', chunk => {
      stderr += chunk;
      
      // Some test runners output to stderr
      const combined = stdout + stderr;
      const liveStats = countCompletedTests(combined);
      if (liveStats) {
        executions[index].liveStats = liveStats;
      }
    });

    child.on('close', exitCode => {
      const duration = (Date.now() - executions[index].startTime) / 1000;
      const fullOutput = stdout + stderr;
      
      executions[index].status = exitCode === 0 ? 'success' : 'failure';
      executions[index].exitCode = exitCode;
      executions[index].stdout = stdout;
      executions[index].stderr = stderr;
      executions[index].duration = duration;
      
      // Parse final stats
      const finalStats = parseFinalSummary(fullOutput) || countCompletedTests(fullOutput);
      if (finalStats) {
        executions[index].finalStats = finalStats;
      }
      
      // Parse failures
      if (exitCode !== 0) {
        executions[index].failures = extractFailures(fullOutput);
      }
      
      resolve();
    });

    child.on('error', err => {
      executions[index].status = 'failure';
      executions[index].error = err.message;
      executions[index].duration = (Date.now() - executions[index].startTime) / 1000;
      resolve();
    });
  });
}

/**
 * Run command multiple times with real-time UI updates
 * Orchestrates sequential or parallel execution with animated progress
 * 
 * @param {string} command - Shell command to execute
 * @param {number} times - Number of times to run
 * @param {boolean} isParallel - Whether to run in parallel
 * @returns {Promise<void>}
 */
async function runMultipleTimes(command, times, isParallel) {
  const startTime = Date.now();
  
  const executions = Array.from({ length: times }, () => ({
    status: isParallel ? 'running' : 'pending',
    spinnerFrame: Math.floor(Math.random() * SPINNER_FRAMES.length),
    liveStats: null,
    finalStats: null,
    failures: [],
    startTime: null,
    exitCode: null,
    duration: null
  }));

  // Initial render
  render(executions, command, isParallel);

  // Spinner interval - updates UI continuously
  const spinnerInterval = setInterval(() => {
    executions.forEach(exec => {
      if (exec.status === 'running') exec.spinnerFrame++;
    });
    render(executions, command, isParallel);
  }, 80);

  if (isParallel) {
    await Promise.all(
      executions.map((_, i) => executeCommand(command, i, executions, isParallel))
    );
  } else {
    for (let i = 0; i < times; i++) {
      executions[i].status = 'running';
      await executeCommand(command, i, executions, isParallel);
    }
  }

  clearInterval(spinnerInterval);
  
  // Final render with all results
  render(executions, command, isParallel);
  
  const duration = (Date.now() - startTime) / 1000;
  displaySummary(executions, duration);
}

/**
 * Main entry point
 * Parses CLI arguments and initiates test execution
 */
function main() {
  const [, , ...args] = process.argv;

  if (args.length < 2) {
    console.error(`${COLORS.red}Error: Invalid arguments${COLORS.reset}\n`);
    console.log(`${COLORS.bright}${COLORS.magenta}Flakify${COLORS.reset} - Unmask flaky tests\n`);
    console.log(`${COLORS.bright}Usage:${COLORS.reset} flakify "<command>" <times> [--parallel]\n`);
    console.log(`${COLORS.bright}Examples:${COLORS.reset}`);
    console.log(`  flakify "yarn test" 10`);
    console.log(`  flakify "npm test" 5 --parallel\n`);
    process.exit(1);
  }

  const isParallel = args.includes('--parallel');
  const cleanArgs = args.filter(arg => arg !== '--parallel');
  
  // Handle both: flakify "yarn test" 10 AND flakify yarn test 10
  const lastArg = cleanArgs[cleanArgs.length - 1];
  const times = parseInt(lastArg, 10);
  
  if (isNaN(times) || times < 1) {
    console.error(`${COLORS.red}Error: <times> must be a positive number${COLORS.reset}`);
    console.error(`${COLORS.dim}Got: "${lastArg}"${COLORS.reset}\n`);
    console.log(`${COLORS.bright}Usage:${COLORS.reset} flakify "<command>" <times> [--parallel]\n`);
    process.exit(1);
  }
  
  const command = cleanArgs.slice(0, -1).join(' ');
  
  if (!command) {
    console.error(`${COLORS.red}Error: No command specified${COLORS.reset}\n`);
    console.log(`${COLORS.bright}Usage:${COLORS.reset} flakify "<command>" <times> [--parallel]\n`);
    process.exit(1);
  }

  runMultipleTimes(command, times, isParallel).catch(error => {
    console.error(`${COLORS.red}Fatal error:${COLORS.reset}`, error);
    process.exit(1);
  });
}

main();
