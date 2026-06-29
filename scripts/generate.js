/**
 * Waiting Feed - AI Content Pipeline
 *
 * Usage:
 *   node generate.js "书名" --channel tech --source chapter-summary.md
 *
 * What it does:
 *   1. Reads a file with chapter summaries
 *   2. Claude extracts 3-5 viewpoints per chapter (Prompt 1)
 *   3. Claude expands each viewpoint into a card (Prompt 2)
 *   4. Claude quality-checks each card (Prompt 3)
 *   5. Outputs PASS cards to cards.json
 *   6. Optionally inserts into Supabase (--upload)
 *
 * Requires: ANTHROPIC_API_KEY env var, SUPABASE_URL and SUPABASE_KEY for upload
 */

const fs = require('fs');
const path = require('path');

// ── Config ──
const SUPABASE_URL = 'https://nptgixzcryfujcscwhhg.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5wdGdpeHpjcnlmdWpjc2N3aGhnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI2NTE1MDMsImV4cCI6MjA5ODIyNzUwM30.vzgNxDJJa3QhOnULev_6pmgRM1wIvplC5rdMBtGcNoA';
const API_KEY = process.env.DEEPSEEK_API_KEY || process.env.ANTHROPIC_API_KEY;
const PROVIDER = process.env.DEEPSEEK_API_KEY ? 'deepseek' : 'anthropic';

if (!API_KEY) {
  console.error('ERROR: Set DEEPSEEK_API_KEY or ANTHROPIC_API_KEY environment variable');
  process.exit(1);
}
console.log(`Using: ${PROVIDER}`);

// ── CLI ──
const args = process.argv.slice(2);
const flags = {};
let bookName = '';

for (const a of args) {
  if (a.startsWith('--')) { const eq = a.indexOf('='); flags[a.slice(2, eq === -1 ? a.length : eq)] = eq === -1 ? true : a.slice(eq + 1); }
  else if (!bookName) bookName = a;
}

if (!bookName) { console.error('Usage: node generate.js "Book Name" --channel tech [--source file.md] [--upload]'); process.exit(1); }

const channel = flags.channel || 'tech';
const sourceFile = flags.source;
const doUpload = !!flags.upload;

// ── LLM API ──
async function llm(systemPrompt, userMessage, maxTokens = 2000) {
  let endpoint, headers, body;

  if (PROVIDER === 'deepseek') {
    endpoint = 'https://api.deepseek.com/v1/chat/completions';
    headers = { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type': 'application/json' };
    body = {
      model: 'deepseek-chat',
      max_tokens: maxTokens,
      temperature: 0.7,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ]
    };
  } else {
    endpoint = 'https://api.anthropic.com/v1/messages';
    headers = { 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
    body = {
      model: 'claude-sonnet-4-6',
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: userMessage }]
    };
  }

  const res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`API error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return PROVIDER === 'deepseek' ? data.choices[0].message.content : data.content[0].text;
}

// ── Prompt 1: Extract Viewpoints ──
async function extractViewpoints(chapterTitle, chapterText) {
  console.log(`  [Prompt 1] Extracting viewpoints from: ${chapterTitle}`);
  const system = `你是一位资深技术编辑，从技术书籍中提取独立、精炼的核心观点。
提取3-5个观点，每个必须：
- 脱离原书上下文也能独立理解
- 对软件工程师有实际启发价值
- 带有"反常识感"或认知增量
- 不是泛泛而谈的常识

只返回JSON数组，不要markdown包装：[{"insight":"一句话观点","source_section":"原书章节","why_matters":"为什么对今天的开发者重要"}]`;

  const text = await llm(system, `【Chapter: ${chapterTitle}】\n${chapterText}`, 1500);
  try { return JSON.parse(text); }
  catch { const m = text.match(/\[[\s\S]*\]/); return m ? JSON.parse(m[0]) : []; }
}

// ── Prompt 2: Generate Card ──
async function generateCard(viewpoint, bookName, channel) {
  console.log(`  [Prompt 2] Card: ${viewpoint.insight.slice(0, 40)}...`);
  const system = `你将一个技术观点展开为一张面向软件工程师的知识卡片。目标读者是AI Coding重度用户，只有20秒到2分钟阅读时间。

要求：
- title：一个引人思考的问题或观点，不超过30字，用中文
- summary：50-80字直接回答标题。不要铺垫，直接给核心信息
- detail：200-400字展开。先讲核心逻辑，再给例子，最后说明为什么重要。避免"综上所述""值得注意的是"
- read_time_seconds：按每分钟500字估算，选[10,20,30,60]之一

风格：像跟同事聊天。不学术、不营销。假设读者有工程背景。
只返回：{"title":"...","summary":"...","detail":"...","read_time_seconds":20}`;

  const text = await llm(system, `【Book】${bookName}\n【Insight】${viewpoint.insight}\n【Why it matters】${viewpoint.why_matters}`, 1500);
  try { return JSON.parse(text); }
  catch { const m = text.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; }
}

// ── Prompt 3: Quality Check ──
async function qualityCheck(card) {
  console.log(`  [Prompt 3] QC: ${card.title}`);
  const system = `你是严格的技术编辑。检查这张卡片：
1. 事实性错误（不确定的标记出来）
2. 常识陷阱（对有经验的工程师没有信息增量）
3. 空洞感（用虚词堆砌，没有具体信息）

只返回：{"verdict":"PASS"|"REVIEW"|"REJECT","issues":["问题描述"]}`;

  const text = await llm(system, `Title: ${card.title}\nSummary: ${card.summary}\nDetail: ${card.detail}\nSource: ${card.source_book}`, 500);
  try { return JSON.parse(text); }
  catch { const m = text.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : { verdict: 'REVIEW', issues: ['parse error'] }; }
}

// ── Upload to Supabase ──
async function uploadCards(cards) {
  for (const c of cards) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/cards`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify({
        channel: c.channel,
        title: c.title,
        summary: c.summary,
        detail: c.detail,
        source_book: c.source_book,
        source_author: c.source_author,
        read_time_seconds: c.read_time_seconds
      })
    });
    if (res.ok) console.log(`  ✅ Uploaded: ${c.title}`);
    else console.error(`  ❌ Failed: ${c.title} - ${await res.text()}`);
  }
}

// ── Main ──
async function main() {
  console.log(`\n📚 Generating cards for: ${bookName} [${channel}]\n`);

  // Read source text
  let chapters = [];
  if (sourceFile && fs.existsSync(sourceFile)) {
    const content = fs.readFileSync(sourceFile, 'utf-8');
    // Split by "## " markdown headings
    const parts = content.split(/\n## /);
    for (const p of parts) {
      const lines = p.trim().split('\n');
      const title = lines[0].replace(/^## /, '').trim();
      const text = lines.slice(1).join('\n').trim();
      if (title && text.length > 50) chapters.push({ title, text });
    }
    console.log(`Found ${chapters.length} chapters in ${sourceFile}\n`);
  } else {
    // No source file: generate from Claude's knowledge of the book
    console.log('No source file provided. Using Claude knowledge base.\n');
    chapters = [{ title: bookName, text: `Generate cards based on your knowledge of this book. Cover the most important and counterintuitive insights.` }];
  }

  // Process each chapter
  const allCards = [];
  for (const ch of chapters) {
    const viewpoints = await extractViewpoints(ch.title, ch.text);
    console.log(`    Got ${viewpoints.length} viewpoints\n`);

    for (const vp of viewpoints) {
      const card = await generateCard(vp, bookName, channel);
      if (!card) { console.log('    ❌ Failed to generate card\n'); continue; }

      card.channel = channel;
      card.source_book = bookName;
      card.source_author = '—'; // can be customized

      const qc = await qualityCheck(card);
      card.verdict = qc.verdict;
      card.issues = qc.issues;

      if (qc.verdict === 'PASS') {
        console.log(`    ✅ PASS: ${card.title}\n`);
        allCards.push(card);
      } else if (qc.verdict === 'REVIEW') {
        console.log(`    ⚠️  REVIEW: ${card.title} — ${qc.issues.join(', ')}\n`);
        allCards.push(card); // include but flag for human review
      } else {
        console.log(`    ❌ REJECT: ${card.title} — ${qc.issues.join(', ')}\n`);
      }

      // Rate limit: 1 request per second
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  // Output
  const outputPath = path.join(__dirname, 'generated-cards.json');
  fs.writeFileSync(outputPath, JSON.stringify(allCards, null, 2));
  console.log(`\n📄 ${allCards.length} cards written to ${outputPath}`);
  console.log('   Review the file, then run with --upload to push to Supabase\n');

  // Upload
  if (doUpload && allCards.length > 0) {
    console.log('Uploading to Supabase...\n');
    await uploadCards(allCards);
    console.log('\nDone! Refresh the app to see new cards.');
  }
}

main().catch(e => { console.error(e); process.exit(1); });
