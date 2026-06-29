/**
 * Waiting Feed - External Content Pipeline
 *
 * Usage:
 *   node fetch-rss.js --channel tech --limit 5 --upload
 *
 * Sources (configurable):
 *   - Hacker News top stories
 *   - dev.to articles (tag: programming, architecture, etc.)
 *   - Custom RSS feeds
 *
 * Pipeline:
 *   1. Fetch articles from configured sources
 *   2. DeepSeek extracts core insight + generates card
 *   3. Quality check
 *   4. Insert into Supabase (with --upload)
 */

// ── Config ──
var SUPABASE_URL = 'https://nptgixzcryfujcscwhhg.supabase.co';
var SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5wdGdpeHpjcnlmdWpjc2N3aGhnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI2NTE1MDMsImV4cCI6MjA5ODIyNzUwM30.vzgNxDJJa3QhOnULev_6pmgRM1wIvplC5rdMBtGcNoA';
var API_KEY = process.env.DEEPSEEK_API_KEY || process.env.ANTHROPIC_API_KEY;
var PROVIDER = process.env.DEEPSEEK_API_KEY ? 'deepseek' : 'anthropic';

// ── CLI ──
var args = process.argv.slice(2);
var flags = {};
for (var i = 0; i < args.length; i++) {
  var a = args[i];
  if (a.startsWith('--')) {
    var eq = a.indexOf('=');
    flags[a.slice(2, eq === -1 ? a.length : eq)] = eq === -1 ? true : a.slice(eq + 1);
  }
}
var channel = flags.channel || 'tech';
var limit = parseInt(flags.limit || '5');
var doUpload = !!flags.upload;

console.log('Provider: ' + PROVIDER + ' | Channel: ' + channel + ' | Limit: ' + limit + '\n');

// ── Sources ──
var SOURCES = {
  hackernews: {
    name: 'Hacker News',
    fetch: function() {
      return fetch('https://hacker-news.firebaseio.com/v0/topstories.json')
        .then(function(r) { return r.json(); })
        .then(function(ids) { return ids.slice(0, limit * 2); })
        .then(function(ids) {
          return Promise.all(ids.slice(0, limit * 2).map(function(id) {
            return fetch('https://hacker-news.firebaseio.com/v0/item/' + id + '.json')
              .then(function(r) { return r.json(); });
          }));
        })
        .then(function(items) {
          return items.filter(function(item) {
            return item && item.title && item.type === 'story';
          }).map(function(item) {
            return {
              title: item.title,
              url: item.url || ('https://news.ycombinator.com/item?id=' + item.id),
              text: (item.text || '').slice(0, 2000)
            };
          });
        });
    }
  },

  devto: {
    name: 'dev.to',
    fetch: function(tag) {
      tag = tag || (channel === 'tech' ? 'programming' : 'career');
      return fetch('https://dev.to/api/articles?tag=' + tag + '&top=7&per_page=' + (limit * 2))
        .then(function(r) { return r.json(); })
        .then(function(items) {
          return items.map(function(item) {
            return {
              title: item.title,
              url: item.url,
              text: (item.description || '').slice(0, 2000)
            };
          });
        });
    }
  }
};

// ── DeepSeek/Anthropic API ──
function llm(systemPrompt, userMessage, maxTokens) {
  maxTokens = maxTokens || 2000;
  var endpoint, headers, body;
  if (PROVIDER === 'deepseek') {
    endpoint = 'https://api.deepseek.com/v1/chat/completions';
    headers = { 'Authorization': 'Bearer ' + API_KEY, 'Content-Type': 'application/json' };
    body = { model: 'deepseek-chat', max_tokens: maxTokens, temperature: 0.7, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userMessage }] };
  } else {
    endpoint = 'https://api.anthropic.com/v1/messages';
    headers = { 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
    body = { model: 'claude-sonnet-4-6', max_tokens: maxTokens, system: systemPrompt, messages: [{ role: 'user', content: userMessage }] };
  }
  return fetch(endpoint, { method: 'POST', headers: headers, body: JSON.stringify(body) })
    .then(function(r) { return r.json(); })
    .then(function(d) { return PROVIDER === 'deepseek' ? d.choices[0].message.content : d.content[0].text; });
}

// ── Card Generation (single prompt: extract + format in one call) ──
function articleToCard(article, ch) {
  var system = '你是一个知识卡片编辑器。从以下文章中提取一个最有价值的观点，生成一张面向软件工程师的知识卡片。\n要求：\n- title：引人思考的问题或观点，不超过30字，用中文\n- summary：50-80字直接给出核心信息\n- detail：200-400字展开。核心逻辑→例子→为什么重要\n- read_time_seconds：选[10,20,30,60]之一\n- 风格：像跟同事聊天。不学术、不营销\n只返回JSON：{"title":"...","summary":"...","detail":"...","read_time_seconds":20}';

  return llm(system, '【文章来源】' + article.title + '\n【文章内容】' + (article.text || article.url), 1500)
    .then(function(text) {
      try { return JSON.parse(text); }
      catch(e) { var m = text.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; }
    });
}

// ── Quality Check ──
function qualityCheck(card) {
  var system = '你是严格的技术编辑。检查这张卡片：1.事实性错误 2.常识陷阱 3.空洞感。只返回：{"verdict":"PASS"|"REVIEW"|"REJECT","issues":[]}';
  return llm(system, 'Title: ' + card.title + '\nSummary: ' + card.summary + '\nDetail: ' + card.detail, 500)
    .then(function(text) {
      try { return JSON.parse(text); }
      catch(e) { var m = text.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : { verdict: 'REVIEW', issues: ['parse error'] }; }
    });
}

// ── Upload ──
function uploadCards(cards) {
  return Promise.all(cards.map(function(c) {
    return fetch(SUPABASE_URL + '/rest/v1/cards', {
      method: 'POST',
      headers: { 'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
      body: JSON.stringify({ channel: c.channel, title: c.title, summary: c.summary, detail: c.detail, source_book: c.source_book, source_author: c.source_author, read_time_seconds: c.read_time_seconds })
    }).then(function(r) {
      if (r.ok) console.log('  - Uploaded: ' + c.title);
      else console.error('  - Failed: ' + c.title);
    });
  }));
}

// ── Main ──
function main() {
  var source = SOURCES.devto; // default: dev.to

  console.log('Fetching from ' + source.name + '...');
  source.fetch(channel === 'tech' ? 'programming' : 'career')
    .then(function(articles) {
      console.log('Got ' + articles.length + ' articles\n');
      var cards = [];
      var chain = Promise.resolve();

      articles.slice(0, limit).forEach(function(article) {
        chain = chain.then(function() {
          console.log('[Generate] ' + article.title.slice(0, 60) + '...');
          return articleToCard(article, channel).then(function(card) {
            if (!card) { console.log('  - Failed to generate\n'); return; }
            card.channel = channel;
            card.source_book = article.title.slice(0, 80);
            card.source_author = source.name;
            return qualityCheck(card).then(function(qc) {
              if (qc.verdict === 'PASS') {
                console.log('  PASS: ' + card.title + '\n');
                cards.push(card);
              } else if (qc.verdict === 'REVIEW') {
                console.log('  REVIEW: ' + card.title + ' — ' + (qc.issues || []).join(', ') + '\n');
                cards.push(card);
              } else {
                console.log('  REJECT: ' + card.title + ' — ' + (qc.issues || []).join(', ') + '\n');
              }
              return new Promise(function(r) { setTimeout(r, 1000); }); // rate limit
            });
          });
        });
      });

      return chain.then(function() {
        console.log('\n' + cards.length + ' cards generated\n');
        if (doUpload && cards.length > 0) {
          console.log('Uploading...');
          return uploadCards(cards).then(function() {
            console.log('\nDone! Refresh to see new cards.');
          });
        } else {
          console.log('Run with --upload to push to Supabase');
        }
      });
    })
    .catch(function(e) { console.error(e); process.exit(1); });
}

main();
