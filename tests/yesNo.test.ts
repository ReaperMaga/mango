/**
 * The yes/no question a reply ends in, answered with a button (app/utils/yesNo.ts). Plain Node:
 *
 *   node --test tests/yesNo.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ANSWERS, yesNoQuestion } from '../app/utils/yesNo.ts'

const reply = [
  'The frontend jobs pass. The Linux test build fails at link time:',
  '',
  '```',
  'rust-lld: error: unable to find library -lwebkit2gtk-4.1',
  '```',
  '',
  '**Fix (not done yet):**',
  '',
  '1. Delete the empty entry: `gh cache delete 12023785104`.',
  '2. Make it hard to break again.',
  '',
  'Should I do both and push the workflow change as a `ci:` commit?',
].join('\n')

test('an offer at the end of a long reply, with code in it', () => {
  assert.deepEqual(yesNoQuestion(reply), { question: 'Should I do both and push the workflow change as a ci: commit?', language: 'en' })
})

test('English offers and confirmations', () => {
  for (const q of [
    'Want me to open a pull request?',
    'Done. Do you want me to run the tests too?',
    'I can also tag it. Shall I?',
    'Would you like me to keep the old name as an alias?',
    'The fix is in place.\n\nIs that okay?',
    'Can I delete the stale branch?',
    '**Should I push it?**',
  ]) assert.equal(yesNoQuestion(q)?.language, 'en', q)
})

test('the question is the last sentence of the last paragraph', () => {
  assert.equal(yesNoQuestion('It builds now. Should I commit it?')?.question, 'Should I commit it?')
  assert.equal(yesNoQuestion('Here is the plan: should I go ahead?')?.question, 'should I go ahead?')
})

test('German and Russian, by the reply\'s own language', () => {
  assert.deepEqual(yesNoQuestion('Der Test läuft durch. Soll ich den Commit pushen?'), { question: 'Soll ich den Commit pushen?', language: 'de' })
  assert.equal(yesNoQuestion('Möchtest du, dass ich auch die Doku anpasse?')?.language, 'de')
  assert.equal(yesNoQuestion('Ist das in Ordnung?')?.language, 'de')
  assert.deepEqual(yesNoQuestion('Сборка проходит. Закоммитить и запушить?'), { question: 'Закоммитить и запушить?', language: 'ru' })
  assert.equal(yesNoQuestion('Нужно ли обновить документацию?')?.language, 'ru')
  assert.equal(yesNoQuestion('Хотите, чтобы я открыл пулл-реквест?')?.language, 'ru')
  assert.equal(yesNoQuestion('Мне удалить старую ветку?')?.language, 'ru')
  assert.deepEqual(ANSWERS.ru, { yes: 'Да', no: 'Нет' })
})

test('choices and open questions are not yes/no', () => {
  for (const q of [
    'Should I use rusqlite or sqlx?',
    'Do you want me to fix it now, or later?',
    'Which branch should I push to?',
    'What should the button say?',
    'How should I name it?',
    'Should I commit what I have?',
    'Soll ich A oder B nehmen?',
    'Welche Variante soll ich nehmen?',
    'Сделать через rusqlite или через sqlx?',
    'Что сделать дальше?',
    'Как назвать ветку?',
  ]) assert.equal(yesNoQuestion(q), null, q)
})

test('questions that do not open like an offer are left alone', () => {
  for (const q of [
    'Есть идеи?',
    'Скорость важна?',
    'Путь к файлу верный?',
    'Any thoughts?',
    'Did you mean the sidebar?',
    'Let me know if you want me to push?',
    'The tests pass?',
    'Thoughts on the naming?',
  ]) assert.equal(yesNoQuestion(q), null, q)
})

test('a reply that ends in something else, or asks more than one thing', () => {
  assert.equal(yesNoQuestion('Should I push?\n\n```sh\ngit push\n```'), null)
  assert.equal(yesNoQuestion('Next steps:\n\n- Should I push?'), null)
  assert.equal(yesNoQuestion('1. Should I push?'), null)
  assert.equal(yesNoQuestion('> Should I push?'), null)
  assert.equal(yesNoQuestion('Should I push? Should I also tag it?'), null)
  assert.equal(yesNoQuestion('Should I push.'), null)
  assert.equal(yesNoQuestion('Done. Should I push it? I can wait.'), null)
  assert.equal(yesNoQuestion(''), null)
})

test('a question asked earlier in the reply does not count', () => {
  assert.equal(yesNoQuestion('Should I push?\n\nNever mind, I pushed it.'), null)
})
