// TEST DOUBLE, not an AI. It answers in the format of a real model so that the tests
// can check everything around the model: what is sent, how answers are checked, stored,
// reviewed and applied, and how errors look. It is never part of a deployment.
//
// It only "finds" things whose words really are in the prompt. So if OCR, PDF reading
// or the project context did not reach the model, the tests fail.

import { createServer } from 'node:http'

let mode = 'normal' // 'quota' makes every request fail as if the allowance were used up
const requests = []

const match = (text, pattern) => pattern.exec(text)?.[0]

function answer(system, user, hasImage) {
  if (hasImage) return 'Meera: AI READ THIS IMAGE\nArjun: exam week, lets move the demo'
  const material = user.slice(user.indexOf('<material'))
  const label = (title) => new RegExp(`(\\w\\d+) (?:\\[\\w+\\] )?${title}`).exec(user)?.[1]
  const out = { title: 'Discussion processed', summary: 'Read the material.', points: [], changes: [], uncertainties: [], questions: [] }

  if (system.includes('The project was just created')) {
    return JSON.stringify({
      ...out, title: 'First structure', summary: 'Two phases, first tasks and one open question.',
      changes: [
        { action: 'update_overview', overview: 'A student research project that compares two decoders for the surface code.' },
        { action: 'add_memory', category: 'objective', title: 'Compare two decoders', body: 'Measure logical error rates.', source: 'S1', quote: match(material, /compare two decoders/i) },
        { action: 'add_memory', category: 'question', title: 'Which simulator to use?' },
        { action: 'add_phase', ref: 'new1', title: 'Research', start_date: '2027-01-04', end_date: '2027-01-31' },
        { action: 'add_milestone', ref: 'new2', phase: 'new1', title: 'Literature review', start_date: '2027-01-04', target_date: '2027-01-20' },
        { action: 'add_phase', ref: 'new3', title: 'Build', start_date: '2027-02-01', end_date: '2027-03-15' },
        { action: 'add_milestone', ref: 'new4', phase: 'new3', title: 'Simulator demo', start_date: '2027-02-01', target_date: '2027-02-20' },
        { action: 'add_task', title: 'List candidate papers', milestone: 'new2', priority: 'high' },
      ],
    })
  }
  if (/move the demo/i.test(material)) {
    return JSON.stringify({ ...out, title: 'Demo date', changes: [{ action: 'update_milestone', id: label('Simulator demo'), target_date: '2027-03-06', reason: 'Exam week was mentioned.', source: 'S1', quote: match(material, /move the demo[^\n]*/i) }] })
  }
  const decision = match(material, /modular architecture/i)
  const action = match(material, /compare databases/i)
  const open = match(material, /database is not final/i)
  if (decision) {
    out.title = 'Discussion processed: Project architecture'
    out.points.push({ type: 'decision', text: 'Use a modular architecture.', quote: decision, source: 'S1' })
    out.changes.push({ action: 'add_memory', category: 'decision', title: 'Use a modular architecture', source: 'S1', quote: decision })
    // A claim without support, to see it flagged.
    out.changes.push({ action: 'add_memory', category: 'decision', title: 'Use MongoDB', source: 'S1', quote: 'everyone agreed on MongoDB' })
  }
  if (action) {
    out.points.push({ type: 'action', text: 'Bilal compares databases.', quote: action, source: 'S1' })
    out.changes.push({ action: 'add_task', title: 'Compare databases', assignee: 'Bilal', source: 'S1', quote: action })
  }
  if (open) {
    out.points.push({ type: 'question', text: 'The database is not chosen.', quote: open, source: 'S1' })
    out.changes.push({ action: 'add_memory', category: 'question', title: 'Which database?', source: 'S1', quote: open })
    out.questions.push('Who makes the final choice of database?')
  }
  return 'Here is the result:\n```json\n' + JSON.stringify(out) + '\n```'
}

createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const send = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  if (req.url === '/mode') { mode = body; return send(200, { mode }) }
  if (req.url === '/requests') return send(200, requests)
  if (req.url !== '/v1/chat/completions') return send(200, { ok: true })
  if (mode === 'quota') return send(429, { error: 'limit' })
  const [system, user] = JSON.parse(body).messages
  const parts = Array.isArray(user.content) ? user.content : [{ type: 'text', text: user.content }]
  const text = parts.find((p) => p.type === 'text').text
  requests.push(text)
  setTimeout(() => send(200, {
    choices: [{ message: { role: 'assistant', content: answer(system.content, text, parts.some((p) => p.type === 'image_url')) } }],
    usage: { prompt_tokens: Math.round(body.length / 4), completion_tokens: 300 },
  }), 400)
}).listen(4010, '127.0.0.1', () => console.log('AI test double on 4010'))
