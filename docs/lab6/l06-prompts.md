# L06 prompts (original LMS text, read 2026-12-09)


Промти до лабораторної роботи
Крок 1. Виносимо правила тестів у скіл unit-testing:
Винеси правила написання юніт-тестів з агента .claude/agents/test-writer.md в окремий скіл .claude/skills/unit-testing/SKILL.md.
У скілі мають бути лише правила для звичайних *.test.ts: фіксований годинник, прибирання після тесту, підміна лише меж вводу-виводу, LLM через фейковий провайдер, без снапшотів динамічного виводу, коментар з очікуваною поведінкою перед кожною перевіркою.
Самого агента не змінюй.
_______
Крок 1. Тестуємо скіл у Skill Creator:
Протестуй скіл unit-testing за допомогою Skill Creator.
Створи 2–3 тест-кейси з фікстурами: невеликі функції, для яких треба написати тести. Порівняй запуск зі скілом і без нього.
У фікстурах не лишай коментарів-підказок.
_______
Крок 2. Додаємо власний кейс до евалів скіла:
Додай до евалів скіла unit-testing мій кейс і запусти його зі скілом і без нього.
Промпт: «Напиши юніт-тести для функції isReviewStale» (код функції нижче).
У відповіді має бути:
1. vi.useFakeTimers() і фіксована дата через vi.setSystemTime()
2. vi.useRealTimers() в afterEach
3. саму isReviewStale не замокано
4. перед кожним expect є коментар з очікуваною поведінкою
_______
Крок 3. Переносимо кейси скіла в пакет evals/:
Перенеси 2 кейси з .claude/skills/unit-testing/evals/ у evals/skills/unit-testing/unit-testing.cases.ts. Промпт бери з prompt.md, код із files/ поклади у fixtures/, твердження з graders/ запиши як practices. Формат дивись у evals/agents/architecture-reviewer/.
_______
Крок 3. Пишемо кейс для агента test-writer:
Заповни evals/agents/test-writer/test-writer.cases.ts 1 кейсом. Код функції isReviewStale візьми з кейсів скіла в evals/skills/unit-testing/fixtures/ і поклади у fixtures/ агента. Промпт кейса: написати юніт-тести для isReviewStale і повернути файл тестів у відповіді, файлів не створювати. Practices: викликає vi.useFakeTimers() і vi.setSystemTime(...); повертає таймери через vi.useRealTimers() в afterEach; не мокає саму isReviewStale; файл починається з блоку «// Covers:». threshold 0.75, maxTurns 12.
_______
Крок 3. Додаємо агенту test-writer нове правило:
Додай в .claude/agents/test-writer.md у розділ Hard rules правило: кожен тестовий файл починається з блоку коментарів «// Covers:» зі списком поведінок, які перевіряє файл.
_______
Крок 4. Створюємо workflow з евалами для GitHub Actions:
Створи .github/workflows/evals.yml. Запуск: на PR, який змінює .claude/**, CLAUDE.md або evals/**, і вручну. 4 jobs: changes визначає змінені скіли й агентів через evals/scripts/ci-detect.mjs; skills і agents запускають евали лише змінених і блокують PR; workflow PR не блокує. Моделі через OpenRouter із секретом OPENROUTER_API_KEY: скіли на deepseek/deepseek-chat, агенти й workflow на anthropic/claude-haiku-4.5. Закоміть це разом зі скілом, агентом і кейсами в нову гілку та відкрий pull request.
_______
Крок 4. Відкриваємо PR, який прибирає 2 правила зі скіла:
У новій гілці прибери зі скіла .claude/skills/unit-testing/SKILL.md 2 правила: про коментар перед кожним expect і про перевірку відповіді LLM за структурою. Більше нічого не змінюй. Закоміть і відкрий pull request.

До наступного блоку

Навчання
