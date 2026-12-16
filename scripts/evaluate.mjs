import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DefaultChatTransport } from "ai";
import { cases } from "../evaluation/cases.mjs";
import { PLAN_TIMEOUT_MS, SCENE_TIMEOUT_MS } from "../src/lib/limits.ts";
import { readProgramStream } from "../src/lib/program-stream.ts";

const [mode, ...ids] = process.argv.slice(2);
if (mode !== undefined && (mode !== "--live" || !ids.length || ids.some((id) => !cases.some((item) => item.id === id)))) {
  throw new Error(`Укажите --live и идентификаторы вопросов. Доступны ${cases.map((item) => item.id).join(", ")}.`);
}

const storage = resolve(".data/evaluation");
await mkdir(storage, { recursive: true });
const folder = await mkdtemp(join(storage, "run-"));
const write = (name, contents) => writeFile(join(folder, name), contents, "utf8");

for (const [group, offset] of [["a", 0], ["b", 1]]) {
  const tasks = cases.map((item, index) => {
    const text = item.staticOnly || (index + offset) % 2 !== 0;
    return [
      `## ${item.question}`,
      text ? item.text : "Задайте этот вопрос в Explain Anything. Исследуйте ответ как обычно.",
    ].join("\n\n");
  });
  await write(`group-${group}.md`, `# Задания для группы ${group.toUpperCase()}\n\n${tasks.join("\n\n")}\n`);
}
await write("transfer.md", [
  "# Вопросы после просмотра ответа",
  "Запишите прогноз и своими словами объясните причину.",
  ...cases.map((item) => `## ${item.question}\n\n${item.transfer}`),
].join("\n\n") + "\n");

const reference = cases.map((item) => [
  `## ${item.id} · ${item.category}`,
  item.question, item.comparison, item.transfer, `Ожидаемый ответ — ${item.expected}`,
].join("\n\n"));
await write("review.md", [
  "# Лист ведущего",
  "Раздайте участникам одну из двух версий. Для каждого вопроса версии A и B меняют местами текст и сцену. Фактический вопрос проверяется отдельно.",
  "Сначала дайте человеку ознакомиться с ответом. Затем покажите соответствующий вопрос из transfer.md. Оцените прогноз и причинное объяснение отдельно по шкале 0 или 1. Для сцены запишите, нашёл ли человек действие без помощи и что он увидел первым. Если приложение показало короткий ответ, отметьте это в графе «Что показано».",
  "Сравнивайте ответы на один и тот же вопрос. Разберите отдельно задания, где изначальный замысел пропустил нужное сравнение, сцена его скрыла или пользователь не нашёл действие.",
  [
    "| Участник | Группа | Вопрос | Что показано | Действие найдено | Прогноз 0/1 | Причина 0/1 | Наблюдение |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    "| | | | | | | | |",
  ].join("\n"),
  ...reference,
].join("\n\n") + "\n");

if (mode === "--live") {
  const transport = new DefaultChatTransport({
    api: "http://127.0.0.1:3000/api/chat",
    headers: { "x-experiment-evaluation": "1" },
  });
  const results = [];
  for (const id of new Set(ids)) {
    const { question } = cases.find((item) => item.id === id);
    const signal = AbortSignal.timeout(PLAN_TIMEOUT_MS + SCENE_TIMEOUT_MS + 5_000);
    const started = Date.now();
    let contract;
    let evaluation;
    try {
      const source = await transport.sendMessages({
        trigger: "submit-message", chatId: id, messageId: undefined, abortSignal: signal,
        messages: [{ id, role: "user", parts: [{ type: "text", text: question }] }],
      });
      const stream = source.pipeThrough(new TransformStream({
        transform(chunk, controller) {
          if (chunk.type === "data-evaluation") evaluation = chunk.data;
          controller.enqueue(chunk);
        },
      }));
      const program = await readProgramStream(stream, signal, undefined, (check) => { contract = check; });
      if (program) await write(`${id}.openui`, program);
      const format = !program || !contract ? "error"
        : contract.fallback ? "fallback" : contract.interaction === "none" ? "text" : "scene";
      results.push({ id, format, ms: Date.now() - started, contract, evaluation });
    } catch (error) {
      try { evaluation = JSON.parse(error.responseBody).evaluation; } catch { /* not a diagnostic response */ }
      results.push({ id, format: "error", ms: Date.now() - started, status: error.statusCode, name: error.name, evaluation });
    }
    console.log(id, results.at(-1).format);
  }
  await write("results.json", JSON.stringify(results, null, 2) + "\n");
}

console.log(folder);
