#!/usr/bin/env node
/**
 * OME 项目验证脚本
 * 检查所有代码文件语法正确并运行测试
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { execSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));

console.log('🔍 OME 项目验证\n');
console.log('='.repeat(50));

let errors = 0;
let warnings = 0;

// 1. 检查必要文件存在
console.log('\n📁 1. 检查文件结构...');
const requiredFiles = [
  'src/index.js',
  'src/config.js',
  'src/db.js',
  'config/openclaw.plugin.json',
];

for (const file of requiredFiles) {
  const path = join(__dirname, file);
  try {
    statSync(path);
    console.log(`  ✅ ${file}`);
  } catch {
    console.log(`  ❌ ${file} 缺失`);
    errors++;
  }
}

// 2. 检查 JSON 语法
console.log('\n📋 2. 检查 JSON 文件...');
const jsonFiles = ['config/openclaw.plugin.json'];

for (const file of jsonFiles) {
  const path = join(__dirname, file);
  try {
    const content = readFileSync(path, 'utf8');
    JSON.parse(content);
    console.log(`  ✅ ${file}`);
  } catch (e) {
    console.log(`  ❌ ${file}: ${e.message}`);
    errors++;
  }
}

// 3. 检查 JS 语法
console.log('\n🔧 3. 检查 JS 文件语法...');
function checkJsFiles(dir, prefix = '') {
  const items = readdirSync(dir);
  
  for (const item of items) {
    const path = join(dir, item);
    const stat = statSync(path);
    const fullPath = prefix ? `${prefix}/${item}` : item;
    
    if (stat.isDirectory()) {
      checkJsFiles(path, fullPath);
    } else if (extname(item) === '.js') {
      try {
        execSync(`node --check "${path}"`, { stdio: 'pipe' });
        console.log(`  ✅ ${fullPath}`);
      } catch {
        console.log(`  ❌ ${fullPath} 语法错误`);
        errors++;
      }
    }
  }
}

try {
  checkJsFiles(join(__dirname, 'src'));
} catch (e) {
  console.log(`  ⚠️  无法读取 src 目录: ${e.message}`);
  warnings++;
}

// 4. 运行单元测试
console.log('\n🧪 4. 运行单元测试...');
try {
  const result = execSync('node --test tests/**/*.test.js', { 
    cwd: __dirname,
    encoding: 'utf8',
    stdio: 'pipe'
  });
  console.log(result);
  console.log('  ✅ 所有测试通过');
} catch (e) {
  console.log(e.stdout || e.message);
  console.log('  ❌ 测试失败');
  errors++;
}

// 5. 统计代码行数
console.log('\n📊 5. 代码统计...');
try {
  const result = execSync('find src -name "*.js" -exec wc -l {} + | tail -1', {
    cwd: __dirname,
    encoding: 'utf8',
    shell: true
  });
  const lines = result.trim().split(/\s+/)[0];
  console.log(`  总代码行数: ${lines}`);
} catch {
  console.log('  ⚠️  无法统计行数');
}

// 汇总
console.log('\n' + '='.repeat(50));
if (errors === 0 && warnings === 0) {
  console.log('✨ 验证通过！项目结构完整，所有测试通过。');
  process.exit(0);
} else {
  console.log(`⚠️ 验证完成: ${errors} 个错误, ${warnings} 个警告`);
  process.exit(errors > 0 ? 1 : 0);
}
