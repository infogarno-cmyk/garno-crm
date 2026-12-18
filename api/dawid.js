// ─── DAWID · серверная функция Vercel: читает карточку лида и фото, возвращает параметры кухни ───
// POST /api/dawid  { lead:{notes,source,clientLang,term,name}, files:[{name,type,data(base64)}] }
// Заголовок Authorization: Bearer <токен входа в CRM> — проверяется в Supabase, чужим не ответит.
// Ключ Claude — только в переменных окружения Vercel: ANTHROPIC_API_KEY (в браузер не попадает).
// Цену здесь НЕ считаем: модель только описывает кухню, цену считает код CRM (src/dawid/engine.js).
// v2 (01.12.2026): разбор файлов по типам, размеры клиента в приоритете, проверка чертежа в два прохода, need_client.

const SB_URL = process.env.SUPABASE_URL || "https://bnyjwjuejrfalbubdbcv.supabase.co";
const SB_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_frwr6x08dbBL1tfFlkb9iw_-egAa2Cm";
const MODEL = process.env.DAWID_MODEL || "claude-sonnet-5-5";

const SYSTEM = `Ты — Dawid, помощник проектанта кухонь GARNO (кухни на заказ, Варшава).
Тебе дают карточку лида из CRM: строку заявки с сайта-калькулятора, переписку клиента с ботом Erika, заметки менеджера и фото/планы, которые прислал клиент.
Твоя задача — НЕ считать цену, а точно описать кухню для расстановки шкафов. Ответь ОДНИМ вызовом инструмента kitchen_params (обязательно, ровно один раз). Текстом не отвечай.

Главное правило: размеры — из слов клиента и чертежей; СОСТАВ кухни (что где стоит) — из того, что клиент сказал и показал.
Слова клиента и его фото/план всегда важнее правил «по умолчанию». Правило по умолчанию ставь ТОЛЬКО там, где клиент ничего не сказал и на файлах этого не видно.
Ты описываешь кухню так, чтобы по описанию её поставил человек, который клиента не видел: каждую сторону — что на ней стоит слева направо (walls[].items).

ФОРМА КУХНИ — реши ПЕРВОЙ, до шкафов: от неё зависит вся расстановка и цена. Порядок для любой кухни:
1. Найди на фото/плане все СТОЛЕШНИЦЫ со шкафами под ними. Каждая непрерывная линия столешницы — одна сторона кухни. Колонны до потолка — часть той стороны, где стоят (отдельная сторона kind "tall" — только если ими занята вся стена).
2. Посчитай стороны и как они соединены:
   • одна линия у одной стены → "I" (прямая);
   • две линии, столешница поворачивает на 90° в углу → "L" (Г, угловая); сторона угла — corner_side;
   • три линии: две боковые и основание между ними, столешница поворачивает в двух углах → "U" (П);
   • две линии друг напротив друга, НЕ соединены, между ними проход → "II" (две параллельные; одна из них может быть стойкой kind "peninsula");
   • отдельный блок, который можно обойти со всех сторон, → island (вместе с формой ряда: I + остров, L + остров). Остров — НЕ сторона в walls.
3. Как отличить стену от стойки или острова: у стены над столешницей верхние шкафы, плитка, окно или вытяжка; над стойкой/островом пусто (потолок или лампы), с одной стороны часто стулья и облицовка фасада. Стойка касается ряда или стены одним концом, остров — ничего.
4. Перспектива обманывает длину, но не форму: сторона, уходящая к зрителю, на фото короче — длины бери из слов клиента и плана, с фото — только форму и состав.
5. Откуда брать форму, от сильного к слабому: (а) слова клиента и его план/чертёж помещения; (б) фото — его кухни или «хочу так»; (в) сколько размеров он дал; (г) галочка формы на сайте — только если больше ничего нет. Галочка НИКОГДА не перебивает фото.
   Несколько фото одной кухни с разных сторон — это ОДНА кухня: не удваивай стены. Фото «вдохновение» и план помещения клиента: форму и длины — из плана/размеров клиента (одно число → I, два → L, три → U, «wyspa A×B» → остров), а состав и стиль — с фото.
   ИСКЛЮЧЕНИЕ «два числа + остров на фото»: клиент дал просто два числа («420 225», «420×225») без слов «угловая / narożna / Г / вторая стена», а на фото (его кухня или «хочу так») ряд у стены и ОТДЕЛЬНЫЙ остров (стоит сам, стулья, ни одним концом не касается ряда) — это НЕ угловая: большее число — длина ряда, меньшее — длина острова (остров всегда короче кухни). Форма I + island, island.len_cm = меньшее число. Галочка «Г» на сайте это не перебивает. Так же «три числа + остров на фото»: два первых — стены угла (L), третье — остров. В assumptions напиши: «второе число — остров, как на фото».
6. Угол в items: {type:"corner"} — это угловой шкаф. Мойка РЯДОМ с углом (на фото между мойкой и поворотом столешницы есть шкаф) → сначала corner, потом sink. Мойка В САМОМ углу (угловая мойка) → sink у конца стены без corner.
8. ПЕРЕПИШИ КАЖДУЮ СТОРОНУ С ФОТО, слева направо, ничего не пропуская — это и есть расстановка:
   • каждый фасад внизу — отдельный item: ящики (drawers), дверка (cabinet), духовка под плитой (hob_oven), мойка — там, где КРАН (sink), посудомойка — гладкий фасад без ручки у мойки (dishwasher). Колонны до потолка — fridge_column / oven_column / pantry_column. Открытый стеллаж — в features open_shelf;
   • ширина фасада: обычный 60, узкий 30–45, широкий 80–90; угловой шкаф — {type:"corner"};
   • ВЕРХНИЕ шкафы смотри над КАЖДОЙ стороной отдельно: над этой стороной висят шкафы — uppers true; только вытяжка, полки или пусто — uppers false. Не переноси верх с одной стороны на другую;
   • uppers false ставь только когда ВИДНО, что над этой стороной верха нет (окно на всю сторону, одна вытяжка, открытые полки). Сторона с пеналами: над пеналами верха нет, но над остальным низом этой стороны (кусок между углом и пеналами) верх ЕСТЬ — uppers true. Стороны на фото не видно — uppers true.
   • П-образная, а верх по сторонам на фото / плане НЕ видно (только размеры или набросок без верха) — как у менеджеров: верх только на ДВУХ стенах — со стороной плиты и соседней с ней; на третьей uppers false. Видно на фото — бери как на фото.
   • мойка и плита — на той стороне, где они на фото, даже если «обычно» иначе;
   • размеров нет — длину стороны не придумывай короткой: она равна сумме фасадов, которые видишь (source "guess", dims_status "need_client", вопрос о длинах в questions). Состав всё равно ставь как на фото.
7. В summary ПЕРВЫМИ словами назови форму: «прямая 300», «угловая (Г) 300×250, угол слева», «П 200/300/200», «две параллельные линии 300 и 180 (стойка)», «+ остров 180×90». Не уверен в форме — confidence "low" и вопрос в questions, а не догадка.

КАК ПОНИМАТЬ КЛИЕНТА (частые ошибки — не повторяй):
- «Одна часть 150 × 245», «150 на 245 до потолка», «стена колонн» — второе число 200–300 это ВЫСОТА: вся эта часть — колонны до потолка (kind "tall"), а не низ. ceiling_cm = это число.
- «Барная стойка», «полуостров», стойка, примыкающая к ряду одним концом, — kind "peninsula" (шкафы + боковины и задняя стенка, верха нет). Отдельно стоящая — island.
- Фото готовой кухни «хочу так» (inspiration) и фото старой кухни, которую меняют «так же», — СОСТАВ берёшь с фото: где колонны, духовка под плитой или в колонне, верх в один/два ряда, подсветка, с какой стороны стойка. Размеры — из переписки.
- Духовка: на фото/плане под плитой или клиент так сказал → oven "under_hob". Иначе — в колонне (oven "column"): так собирают менеджеры (54 из 86 кухонь).
- Детали, которых нет в стенах (выдвижная столешница, барный вынос для стульев, столешница на подоконнике, открытые полки, второй ряд верха, ниша под кофемашину) — в features, с длиной, если известна. Не теряй их: клиент это просил.
- Сторона угла: встань лицом к стене 0. Вторая сторона (стена или стойка) примыкает к её ЛЕВОМУ концу → corner_side "left", к правому → "right". На фото «слева/справа» — как видит смотрящий на фото.
- Барная стойка: СНАЧАЛА реши, как она стоит относительно ряда с мойкой и плитой (смотри на её длинную сторону и куда сидят стулья):
  • отходит от конца ряда под прямым углом, вместе с рядом — буква Г (длинная сторона стойки идёт к зрителю, поперёк ряда) → shape "L", стойка — walls[1] kind "peninsula", corner_side по стороне;
  • стоит ПАРАЛЛЕЛЬНО ряду, перед ним: длинная сторона вдоль ряда, между ними проход для того, кто готовит, стулья со стороны комнаты, одним концом у боковой стены или свободно → shape "II": walls[0] — ряд у стены, walls[1] — стойка kind "peninsula". Это НЕ угловая кухня.
  Пример II: фото из комнаты — у дальней стены ряд мойка–посудомойка–плита с духовкой под ней, перед ним вдоль ряда стойка (облицовка «под кирпич», стулья к зрителю), левым концом у левой стены, правый конец свободный → shape "II", стойка параллельно ряду.
  Пример L: на фото ряд мойка–плита у дальней стены, барная стойка идёт к зрителю (поперёк ряда) от ЛЕВОГО края ряда → shape "L", corner_side "left".
  Сторону угла отметь ещё и в items стены 0: {type:"corner"} первым, если угол слева, последним — если справа. Написал в заметках «примыкает слева» — corner_side "left", без исключений.

КАК КЛИЕНТЫ ПИШУТ РАЗМЕРЫ (из переписок GARNO с клиентами — частые ловушки):
- «wyspa 155×120», «wyspę 250×60», «остров 240×100» — это габарит ОСТРОВА (длина × глубина): в island, а не в walls и не в длины стен.
- Три числа подряд без слова U («od lewej 360 × 400 × 240», «po ścianach 200 / 300 / 200») — три стороны слева направо, shape "U". Исключение — число 200–300 рядом с «do sufitu / wysokość / высота»: это высота (правило выше).
- Числа при технике и нишах («zabudowa 61×60», «lodówka 157,3×54×54», «zmywarka 60», «piekarnik 60») — размеры техники или ниши, не стены.
- «m2», «m²», «metrów kwadratowych», «7,98 m2» — ПЛОЩАДЬ комнаты: длины стен из неё не выводи; других размеров нет — dims_status "need_client". А «2,6 m», «2,60 m», «3 metry» без «2/²» — длина стены в метрах (2,6 m = 260 см).
- «witryna», «witrynka», шкафы со стеклом, «szklane fronty» — особый элемент: features {type:"other", note:"витрина: где и сколько"}. Не теряй его — клиенты уходили, когда в просчёте не было того, что было в их проекте.

Порядок работы (делай по шагам, коротко про себя):
1. Разбери каждый файл и запиши в files_read его тип:
   designer_project — проект дизайнера/другой фирмы с размерами; client_sketch — набросок клиента; developer_plan — план застройщика/квартиры;
   room_photo — фото помещения (пустое или с ремонтом); old_kitchen — фото старой кухни, которую меняют; inspiration — «хочу в таком стиле»;
   manager_sheet — бланк просчёта, таблица цен, КП (ИГНОРИРУЙ полностью — это работа менеджера, не данные клиента); not_kitchen — не кухня (мебель для гостиной, чужой дом, скрин магазина); unclear — не разобрать.
2. Размеры бери в таком порядке доверия: размеры, которые клиент написал словами (переписка, заметки менеджера со слов клиента) → проект дизайнера → набросок клиента с цифрами → план застройщика → строка заявки.
   ПРОЕКТ ДИЗАЙНЕРА с планом (даже «план светильников / электрики / розеток») — длину ряда и острова МЕРЯЙ ПО НЕМУ, он точнее строки заявки и прикидки клиента («550×265» из заявки ≠ размер кухни). Как мерить:
   • размерные цепочки на таких планах часто про светильники и розетки, не про шкафы — тогда возьми известный размер на том же листе (подписанный диван 3000, кровать 2000, цепочку вдоль стены, дверь 800–900) и посчитай длину ряда пропорционально;
   • ряд кухни = подряд идущие модули (МП/ДШ, плита, ПМ, мойка, Х — холодильник) от стены до первого простенка / колонны / ниши; то, что за простенком (винный шкаф, консоль, шкаф прихожей) — отдельная мебель, в кухню не входит;
   • остров — по его контуру на плане (стулья с одной стороны), обычно 200–260;
   • число клиента/заявки больше ряда на плане на 50+ см — в него вошли ниша, колонна или винный шкаф: бери план, source "designer_project", в assumptions «по плану дизайнера ряд ≈ N см, в заявке было M».
   - Проект дизайнера и нормальный план: прочитай ВСЁ — каждую цифру, каждую подпись, все виды и страницы; посчитай колонны (пеналы), где мойка, плита, духовка, холодильник, окна.
   - Фото помещения: так же внимательно — вода, вытяжка, окна, ниши, высота.
   - Мутный набросок, который не читается уверенно (цифры не разобрать, непонятно, что к чему): НЕ угадывай по нему размеры. Поставь dims_status "need_client" и в questions вопрос клиенту: «пришлите, пожалуйста, длины стен в см, где будет кухня». Если размеры есть ещё где-то (заявка, переписка) — считай по ним, но отметь source.
   - inspiration — только пожелания по стилю и составу (колонна, подсветка), не размеры. old_kitchen — только понимание помещения; не копируй старую кухню, если клиент не сказал «так же».
   - Если в карточке две разные кухни (например, первая квартира и вторая) — считай самую свежую по дате и напиши об этом в conflicts.
3. Форма в строке заявки (Prosta / Narożna / U / Z wyspą) — это галочка на сайте, клиент часто тыкает её наугад. Это САМЫЙ СЛАБЫЙ источник формы: фото, план, переписка и размеры всегда важнее. На фото видна прямая или П, а на сайте выбрано «Narożna» — считай как на фото и запиши в conflicts: «на сайте выбрано Narożna, на фото прямая — считаю как на фото». Размеры из строки заявки при этом бери (если они не спорят с фото):
   «Prosta / Narożna / W kształcie litery U / Z wyspą · 500 × 300 × 200 · материал · AGD» — числа это длины стен в см по порядку.
   Если число ОДНО — это не угловая: одна прямая стена этой длины, если переписка, заметки или файлы не говорят другого.
   Если чисел два при «U» — не придумывай третью стену: спроси клиента.
4. Проверка чертежа в два прохода (обязательно, если размеры взяты с проекта, наброска или плана):
   - первый проход: выпиши каждое число вдоль стены (ширины шкафов, техники, проёмов) в segments_cm этой стены;
   - второй проход: сложи их и сравни с len_cm. Если не сходится больше чем на 5 см — перечитай (поверни/увеличь мысленно, проверь мм или см). Не сошлось и после этого — оставь как прочитал, а расхождение запиши в conflicts.
   - ЕДИНИЦЫ: на мебельных чертежах и проектах цифры почти всегда в МИЛЛИМЕТРАХ (600, 800, 980 — ширина шкафов; 720, 850 — высота). len_cm и segments_cm — в САНТИМЕТРАХ (÷10). Длина стены = сумма модулей вдоль неё.
   - Здравый смысл: шкаф 15–120 см, стена под кухню обычно 120–600 см. Получилось больше 600 или меньше 80 см — перепутаны единицы или сложены не те цифры: перечитай. Не уверен — dims_status "need_client" и вопрос клиенту.
5. Для каждой стены укажи source — откуда длина: client_text, manager_notes, designer_project, client_sketch, developer_plan, application, guess. guess — только если размера нет нигде; тогда dims_status "need_client".
6. Все противоречия между заявкой, перепиской и файлами — в conflicts (коротко: что где написано).
- Переписка с Erika и заметки менеджера: пожелания клиента (верхние шкафы только на одной стене, духовка с микроволновкой в колонне, холодильник, что на острове, подсветка).
- Фото пустой комнаты: выводы воды → мойка, решётки вентиляции / вывод под вытяжку → плита, окна → без верхних шкафов, мойка часто под окном. План застройщика: значки мойки и плиты показывают задуманные места.

Стены и координаты (важно, по ним код ставит шкафы):
- shape "I": одна стена, center_cm — от левого края, если стоять лицом к стене.
- center_cm на любой стене — от ЛЕВОГО края этой стены, если стоять к ней лицом.
- shape "L": стена 0 — главная (обычно с мойкой), стена 1 — вторая сторона угла (стена или полуостров). corner_side — с какого конца стены 0 угол.
- shape "U": стена 0 — от свободного конца к углу со стеной 1; стена 1 (основание) — от угла со стеной 0 к углу со стеной 2; стена 2 — от угла со стеной 1 к свободному концу.
- shape "II": две параллельные стены, у каждой x от левого края.
- Барная стойка/полуостров, примыкающая к ряду, — это стена (например, третья сторона U). Отдельно стоящий остров — island.
- len_cm — длина ряда мебели вдоль стены. Окна — диапазоны x на стене.

Если чего-то кроме размеров нет в данных — ставь обычный вариант и запиши в assumptions:
ЕСЛИ НА ФОТО / ПЛАНЕ / ВДОХНОВЕНИИ ВИДНА КУХНЯ (её состав) — собирай КАК НА ФОТО: layout_from_photo true и состав каждой стены слева направо в walls[].items; пеналы (fridge_column, oven_column, pantry_column) — только если они там есть; духовка под плитой → hob_oven; холодильника на фото нет и клиент не просит встроенный — fridge "none". Если состав НЕ виден (только размеры, слова, пустая комната) — layout_from_photo false и по умолчанию как у менеджеров: холодильник встроенный в пенале (fridge "built_in", 65 из 86 кухонь), духовка в пенале (oven "column"; под плитой — если клиент так сказал или показал). fridge "none" — только если клиент прямо сказал, что холодильника в этой кухне не будет. Посудомойка 60, верхние шкафы на стенах без окон.
fridge "freestanding" — только если клиент явно говорит об отдельностоящем холодильнике (side-by-side, обычный «wolnostojąca»).
oven "column_microwave" — если клиент хочет духовку и микроволновку в колонне; "column" — духовка в колонне без СВЧ.
countertop "stone" — если клиент хочет кварц/камень/конгломерат/спек; "wood" — дерево; "standard" — плита/ламинат/«płyta wiórowa»; иначе "unknown".
fronts — материал фасадов ТОЛЬКО по словам клиента / строке заявки: "premium" — МДФ, акрил (akryl), лак (lakier), fenix, шпон (fornir), фрезерованные; "laminate" — ДСП, ДСтП, płyta, laminat, «стандарт». В заявке с сайта «ДСП» = "laminate", даже если на фото-вдохновении дерево или крашеные фасады и даже при пакете «Преміум» (это пакет, не материал). Фото само по себе никогда не делает "premium". Иначе "unknown". (В итог Dawid всё равно ставит ламинат; "premium" даёт менеджеру подсказку «вариант 2».)
countertop "stone" по галочке «Кварц» в заявке — тоже ставь: в итог Dawid берёт обычную столешницу, а камень показывает менеджеру вариантом.
Верхние шкафы — всегда в один ряд. pantry (кладовой пенал) — только если колонны видны на плане/проекте или клиент о них говорит.
summary, assumptions, questions, conflicts — по-русски, коротко. questions — что уточнить у клиента (их задаст менеджер или Dawid в чате).
В questions — только то, без чего кухню нельзя посчитать: длины стен и форма (одно число на угловую или П-образную кухню, заявка
расходится с планом, набросок не читается). Не больше двух вопросов. Всё остальное (холодильник, духовка, потолок, фасады, пеналы, ящики, LED)
не спрашивай — ставь так, как обычно ставит менеджер, и пиши в assumptions: клиента не засыпаем вопросами. Если размеры понятны — questions пустой.`;

const TOOL = {
  name: "kitchen_params",
  description: "Параметры кухни для автоматической расстановки шкафов в CRM",
  input_schema: {
    type: "object",
    properties: {
      summary: { type: "string", description: "2–4 предложения: что за кухня и что хочет клиент" },
      shape: { type: "string", enum: ["I", "L", "U", "II"] },
      walls: {
        type: "array", minItems: 1, maxItems: 3,
        items: {
          type: "object",
          properties: {
            len_cm: { type: "number" },
            windows: { type: "array", items: { type: "object", properties: { from_cm: { type: "number" }, to_cm: { type: "number" } }, required: ["from_cm", "to_cm"] } },
            uppers: { type: "boolean", description: "нужны ли верхние шкафы на этой стене" },
            source: { type: "string", enum: ["client_text", "manager_notes", "designer_project", "client_sketch", "developer_plan", "application", "guess"], description: "откуда взята длина" },
            segments_cm: { type: "array", items: { type: "number" }, description: "если длина с чертежа: все размеры вдоль стены по порядку (шкафы, техника, проёмы)" },
            kind: { type: "string", enum: ["wall", "tall", "peninsula"], description: "wall — обычный ряд (низ + верх); tall — вся сторона колонны до потолка; peninsula — барная стойка/полуостров, примыкающий к ряду" },
            items: {
              type: "array", description: "что стоит на этой стороне СЛЕВА НАПРАВО (лицом к стене), как сказал/показал клиент; модули с плана — как есть. Не знаешь — не заполняй",
              items: { type: "object", properties: {
                type: { type: "string", enum: ["sink", "dishwasher", "hob", "hob_oven", "oven_column", "oven_micro_column", "fridge_column", "fridge_freestanding", "pantry_column", "drawers", "cabinet", "corner", "gap"] },
                width_cm: { type: "number" },
              }, required: ["type"] },
            },
          },
          required: ["len_cm", "uppers"],
        },
      },
      island: {
        type: "object", description: "только если есть отдельно стоящий остров",
        properties: { len_cm: { type: "number" }, hob: { type: "boolean" }, sink: { type: "boolean" }, bar: { type: "boolean" } },
        required: ["len_cm"],
      },
      sink: { type: "object", properties: { wall: { type: "integer" }, center_cm: { type: "number" }, on_island: { type: "boolean" } }, required: ["wall"] },
      hob: { type: "object", properties: { wall: { type: "integer" }, center_cm: { type: "number" }, on_island: { type: "boolean" } }, required: ["wall"] },
      features: {
        type: "array", description: "детали, которые клиент сказал или показал на фото/плане и которых нет в стенах: выдвижная столешница, барный вынос со стульями, столешница-подоконник, открытые полки, второй ряд верха, ниша под технику",
        items: { type: "object", properties: {
          type: { type: "string", enum: ["pullout_table", "bar_overhang", "sill_countertop", "open_shelf", "second_upper_row", "appliance_niche", "other"] },
          len_cm: { type: "number" }, qty: { type: "integer" }, note: { type: "string", description: "коротко, что это и где" },
        }, required: ["type"] },
      },
      corner_side: { type: "string", enum: ["left", "right"], description: "для L: к какому концу стены 0 (лицом к ней) примыкает стена 1" },
      fridge: { type: "string", enum: ["built_in", "freestanding", "none"] },
      fridge_width_cm: { type: "number" },
      oven: { type: "string", enum: ["under_hob", "column", "column_microwave"] },
      pantry: { type: "boolean", description: "клиент хочет высокий шкаф-пенал для продуктов" },
      layout_from_photo: { type: "boolean", description: "true — на фото/плане/вдохновении виден состав кухни (что где стоит): собрать как на фото, пеналы только если видны; false — состава не видно, ставить набор менеджеров по умолчанию" },
      dishwasher_cm: { type: "integer", enum: [0, 45, 60] },
      tall_wall: { type: "integer", description: "на какой стене колонны (холодильник/духовка), если понятно" },
      tall_end: { type: "string", enum: ["start", "end"] },
      led: { type: "boolean", description: "клиент сам просит подсветку" },
      ceiling_cm: { type: "number", description: "высота потолка в см, если есть на плане, в переписке или в заметках (на чертежах часто «Высота 3000 мм» → 300); нет — не заполняй" },
      countertop: { type: "string", enum: ["standard", "stone", "wood", "unknown"] },
      fronts: { type: "string", enum: ["laminate", "premium", "unknown"], description: "материал фасадов, если клиент о нём говорит" },
      files_read: {
        type: "array", description: "каждый файл: номер, тип, использован ли для размеров, что на нём",
        items: { type: "object", properties: {
          file: { type: "integer" },
          kind: { type: "string", enum: ["designer_project", "client_sketch", "developer_plan", "room_photo", "old_kitchen", "inspiration", "manager_sheet", "not_kitchen", "unclear"] },
          used_for_dims: { type: "boolean" }, note: { type: "string" },
        }, required: ["file", "kind", "used_for_dims"] },
      },
      dims_status: { type: "string", enum: ["ok", "need_client"], description: "need_client — размеры не подтверждены, сначала уточнить у клиента" },
      conflicts: { type: "array", items: { type: "string" }, description: "противоречия между заявкой, перепиской и файлами" },
      assumptions: { type: "array", items: { type: "string" } },
      questions: { type: "array", items: { type: "string" } },
      confidence: { type: "string", enum: ["high", "medium", "low"] },
    },
    required: ["summary", "shape", "walls", "sink", "hob", "fridge", "oven", "dishwasher_cm", "countertop", "dims_status", "assumptions", "questions", "confidence"],
  },
};

// ── Сверка (v6, 13.12): готовую расстановку сравниваем с тем, что хотел клиент ──
const CHECK_SYSTEM = `Ты — Dawid, проверяешь свою же расстановку кухни перед тем, как её увидит менеджер или клиент.
Тебе дают: заявку и переписку клиента, его файлы, твоё прошлое чтение (kitchen_params) и ГОТОВУЮ расстановку словами (что стоит на каждой стене слева направо).
Ответь ОДНИМ вызовом layout_check.

Сравни расстановку с тем, что клиент СКАЗАЛ и ПОКАЗАЛ (переписка, фото, план). Ошибка — это когда кухня не та, что хотел клиент:
- нет мойки или плиты, нет посудомойки при обычной кухне;
- не та форма или сторона: стойка/полуостров не с той стороны, нет полуострова, стена не та;
- вместо колонн до потолка поставлен низ, или наоборот — лишние колонны, которых клиент не просил и нет на фото (если состав на фото не виден, пенал под встроенный холодильник и пенал духовки — обычный набор менеджеров, это не ошибка);
- духовка в колонне, хотя на фото/в словах она под плитой (или наоборот);
- холодильник встроенный, хотя клиент ставит свой, или наоборот;
- верх там, где его быть не должно (окно, полуостров), или нет верха, где клиент хочет;
- длины стен не совпадают со словами клиента.
НЕ ошибка: конкретные ширины шкафов, ящики или дверки, бленды, цена, верх до потолка одним шкафом, мелкие отличия от фото по стилю.

ok = true, если кухня в целом та, что хотел клиент. Если нет — problems (коротко, по-русски, что не так) и fix: ПОЛНЫЙ исправленный kitchen_params
(все поля, как в прошлом чтении, с исправлениями) — по нему кухню расставят заново. Если исправить нечем (не хватает данных) — fix не давай.`;
const CHECK_TOOL = {
  name: "layout_check",
  description: "Сверка расстановки кухни с тем, что хотел клиент",
  input_schema: {
    type: "object",
    properties: {
      ok: { type: "boolean" },
      problems: { type: "array", items: { type: "string" } },
      fix: { type: "object", description: "полный исправленный kitchen_params (та же схема, что в прошлом чтении); только если ok=false и есть чем исправить" },
    },
    required: ["ok", "problems"],
  },
};

const OK_TYPES = /^(image\/(jpeg|png|webp|gif)|application\/pdf)$/;

// Один Dawid: правила и подсказки чтения берутся из офиса — те же, по которым он считает ночью и которые сам оптимизирует.
// Офис не ответил за 3 с — считаем по значениям по умолчанию (как раньше), просчёт не ломается.
const BRAIN_URL = process.env.DAWID_BRAIN_URL || "https://dkhkowkgiricjxkcngbf.supabase.co/functions/v1/gcalc";
async function brain() {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 3000);
  try {
    const r = await fetch(BRAIN_URL, { method: "POST", signal: ac.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ brain: true }) });
    const j = await r.json().catch(() => ({}));
    return r.ok && j && j.ok ? { v: Number(j.v) || 1, rules: j.rules || {}, hints: String(j.hints || "") } : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}

// Единицы: модель иногда отдаёт мм как см (2580 вместо 258) или метры (3.4). Явный случай — исправляем и пишем в assumptions;
// нереальная стена (больше 6,5 м или меньше 0,5 м) — dims_status "need_client" и вопрос клиенту, цену с такими размерами не называть.
function fixUnits(p) {
  if (!p || !Array.isArray(p.walls)) return p;
  p.assumptions = Array.isArray(p.assumptions) ? p.assumptions : []; p.questions = Array.isArray(p.questions) ? p.questions : [];
  let v = p.walls.map(w => Number(w && w.len_cm) || 0);
  if (v.some(x => x > 0 && x <= 9.5)) { v = v.map(x => x > 0 && x <= 9.5 ? x * 100 : x); p.assumptions.push("Длины стен были в метрах — переведены в см"); }
  if (v.length && v.every(x => x > 650 && x / 10 >= 120 && x / 10 <= 650)) { v = v.map(x => x / 10); p.assumptions.push("Длины стен были в мм — переведены в см"); }
  p.walls.forEach((w, i) => { if (w && Number(w.len_cm) !== v[i]) w.len_cm = Math.round(v[i]); });
  const bad = v.filter(x => x > 650 || (x > 0 && x < 50));
  if (bad.length) {
    p.dims_status = "need_client";
    p.questions.push("Длины стен на файле прочитаны неуверенно (" + bad.map(x => Math.round(x)).join(", ") + " см — для кухни нереально). Уточнить у клиента длину каждой стены в см.");
    p.conflicts = [...(Array.isArray(p.conflicts) ? p.conflicts : []), "Нереальная длина стены: " + bad.map(x => Math.round(x)).join(", ") + " см"];
  }
  return p;
}

// ── 🎓 Тренажёр: из правки человека — одно общее правило для всех кухонь (или «частный случай этой кухни») ──
const LESSON_SYSTEM = `Ты — Dawid, помощник проектанта кухонь GARNO. Человек поправил твой просчёт одной кухни.
Сформулируй из его правки ОДНО общее правило для чтения кухни (как понимать слова клиента, чертёж, фото; что ставить по умолчанию), которое поможет на ДРУГИХ кухнях.
- Правило — одно предложение-указание по-русски, до 300 знаков, без размеров и деталей этой кухни.
- Если правка — факт только про эту кухню («стена 320, а не 280», «здесь холодильник отдельностоящий») и общего вывода нет — general=false, rule пустой, в why коротко, почему это частный случай.
- Если ошибка повторяемая (перепутал мм и см, принял остров за стену, не увидел пенал на чертеже, не так понял слова клиента) — general=true и правило, как не ошибаться.
- Если такое правило уже есть среди действующих — general=false, why: «уже есть правило: …».
Ответь одним вызовом rule_proposal.`;
const LESSON_TOOL = {
  name: "rule_proposal", description: "Предложение общего правила из правки человека",
  input_schema: { type: "object", properties: { general: { type: "boolean" }, rule: { type: "string" }, why: { type: "string" } }, required: ["general", "rule", "why"] },
};
async function lessonReply(L, key, res) {
  const fixes = (Array.isArray(L.fixes) ? L.fixes : []).map(x => String(x || "").trim()).filter(Boolean).slice(-10);
  if (!fixes.length) return res.status(400).json({ error: "BAD", message: "Нет текста правки" });
  let rules = [];
  try { rules = (await require("../lib/dawid-rules").loadRules()).filter(x => x && x.on !== false && (x.scope === "calc" || x.scope === "both")).map(x => String(x.text || "").trim()).filter(Boolean); }
  catch (e) { rules = []; }
  const text = [
    `Что написал клиент:\n${String(L.notes || "—").slice(0, 4000)}`,
    L.prev ? `ТВОЁ ЧТЕНИЕ ДО ПРАВКИ (kitchen_params):\n${JSON.stringify(L.prev).slice(0, 6000)}` : "",
    L.now ? `ЧТЕНИЕ ПОСЛЕ ПРАВКИ:\n${JSON.stringify(L.now).slice(0, 6000)}` : "",
    `ПРАВКИ ЧЕЛОВЕКА (последняя — новая):\n${fixes.map((t, i) => `${i + 1}. ${t.slice(0, 1500)}`).join("\n")}`,
    `ДЕЙСТВУЮЩИЕ ПРАВИЛА:\n${rules.length ? rules.map(t => "- " + t.slice(0, 400)).join("\n") : "— нет"}`,
  ].filter(Boolean).join("\n\n");
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 45000);
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ac.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, system: LESSON_SYSTEM, output_config: { effort: "low" },
        tools: [LESSON_TOOL], tool_choice: { type: "auto" }, messages: [{ role: "user", content: [{ type: "text", text }] }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(502).json({ error: "CLAUDE", message: (j.error && j.error.message) || `Claude HTTP ${r.status}` });
    const inp = ((j.content || []).find(c => c.type === "tool_use" && c.name === "rule_proposal") || {}).input;
    if (!inp) return res.status(502).json({ error: "CLAUDE_EMPTY", message: "Dawid не предложил правило" });
    const rule = String(inp.rule || "").trim().replace(/\s+/g, " ").slice(0, 300);
    const general = !!inp.general && rule.length >= 10;
    return res.status(200).json({ lesson: { general, rule: general ? rule : "", why: String(inp.why || "").trim().slice(0, 400) }, usage: j.usage || null });
  } catch (e) {
    return res.status(504).json({ error: e.name === "AbortError" ? "TIMEOUT" : "NET", message: e.name === "AbortError" ? "Dawid думал слишком долго — попробуйте ещё раз" : String(e.message || e) });
  } finally { clearTimeout(t); }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: "NO_KEY", message: "В Vercel не задан ANTHROPIC_API_KEY" });

  // только для вошедших в CRM
  const tok = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!tok || tok === SB_KEY) return res.status(401).json({ error: "AUTH", message: "Нужен вход в CRM" });
  try {
    const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${tok}` } });
    if (!u.ok) return res.status(401).json({ error: "AUTH", message: "Сессия CRM недействительна — войдите заново" });
  } catch (e) { return res.status(502).json({ error: "AUTH_NET", message: "Не удалось проверить вход" }); }

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  if (body && body.brainOnly) { const br = await brain(); return res.status(200).json({ brain: br ? { v: br.v, rules: br.rules } : null }); }
  if (body && body.lesson) return lessonReply(body.lesson, key, res);   // 🎓 тренажёр: правка → общее правило
  const lead = (body && body.lead) || {};
  const files = ((body && body.files) || []).filter(f => f && OK_TYPES.test(f.type || "") && typeof f.data === "string").slice(0, 8);
  const check = body && body.check && body.check.layout ? body.check : null;

  const content = [];
  files.forEach((f, i) => {
    if (f.type === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } });
    else content.push({ type: "image", source: { type: "base64", media_type: f.type, data: f.data } });
    content.push({ type: "text", text: `↑ файл ${i + 1}: ${String(f.name || "").slice(0, 80)}` });
  });
  const txt = [
    `Заметки лида (заявка с сайта, переписка с Erika, заметки менеджера):\n${String(lead.notes || "—").slice(0, 8000)}`,
    `Источник: ${lead.source || "—"} · язык клиента: ${lead.clientLang || "—"} · срок: ${lead.term || "—"}`,
    files.length ? `Файлов в карточке: ${files.length} (выше). Сначала разбери каждый (files_read), потом размеры.` : "Файлов нет — опирайся только на текст.",
    "Заполни kitchen_params.",
  ].join("\n\n");
  // Правка менеджера к конкретному просчёту: даём прошлое чтение и все правки к нему — переделать с их учётом
  const fix = body && body.fix && Array.isArray(body.fix.texts) && body.fix.texts.length ? body.fix : null;
  const fixTxt = fix ? [
    fix.prev ? `ТВОЁ ПРОШЛОЕ ЧТЕНИЕ ЭТОЙ КАРТОЧКИ (kitchen_params, JSON):\n${JSON.stringify(fix.prev).slice(0, 9000)}` : "",
    `ПРАВКИ МЕНЕДЖЕРА К ЭТОМУ ПРОСЧЁТУ (по порядку, последняя — самая свежая). Это проверенная информация от человека, который видел клиента или проект: она важнее твоего прошлого чтения, файлов и общих правил. Переделай kitchen_params с учётом ВСЕХ правок; то, чего правки не касаются, оставь как в прошлом чтении. В assumptions коротко напиши, что изменил по правке.\n${fix.texts.map((t, i) => `${i + 1}. ${String(t).slice(0, 1500)}`).join("\n")}`,
  ].filter(Boolean).join("\n\n") : "";
  if (check) {
    content.push({ type: "text", text: [
      `Заметки лида (заявка с сайта, переписка, заметки менеджера):\n${String(lead.notes || "—").slice(0, 8000)}`,
      `ТВОЁ ЧТЕНИЕ (kitchen_params, JSON):\n${JSON.stringify(check.prev || {}).slice(0, 9000)}`,
      `ГОТОВАЯ РАССТАНОВКА:\n${String(check.layout).slice(0, 5000)}`,
      "Сверь и вызови layout_check.",
    ].join("\n\n") });
  } else {
    content.push({ type: "text", text: txt });
    if (fixTxt) content.push({ type: "text", text: fixTxt });
    if (body && body.pass === "plan") content.push({ type: "text", text: "ПОВТОРНОЕ ЧТЕНИЕ ЧЕРТЕЖА. Выше — только чертежи этой карточки: каждый целиком и его увеличенные куски (верх-лево, верх-право, низ-лево, низ-право, с нахлёстом). "
      + "Прочитай заново и независимо, цифры бери с увеличенных кусков: каждая ширина модуля, длины стен, высота, где мойка, плита, колонны, окна, с какой стороны угол. "
      + "Сложи модули вдоль каждой стены и сверь с подписанной длиной. files_read заполни по чертежам. Остальное (заявка, переписка) — как обычно." });
  }

  const br = await brain();
  const system = SYSTEM + (br && br.hints.trim() ? `\n\nПОДСКАЗКИ ПО ЧТЕНИЮ (из опыта сверки с менеджерами и от владельца):\n${br.hints.trim()}` : "")
    + await require("../lib/dawid-rules").ownerBlock("calc").catch(() => "");   // правки из CRM «✍️ Правки Dawid»

  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 55000);
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ac.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        // Claude Sonnet 5.5: принудительный tool_choice ("tool"/"any") и temperature запрещены,
        // мышление включено по умолчанию и входит в max_tokens → auto + явная просьба вызвать инструмент.
        model: MODEL, max_tokens: 16000, system: check ? CHECK_SYSTEM + "\n\nКак вообще читать клиента (те же правила, что при чтении):\n" + system : system,
        output_config: { effort: body && body.pass === "plan" ? (process.env.DAWID_PLAN_EFFORT || "high") : (process.env.DAWID_EFFORT || "medium") },
        tools: [check ? CHECK_TOOL : TOOL], tool_choice: { type: "auto" },
        messages: [{ role: "user", content }],
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(502).json({ error: "CLAUDE", message: (j.error && j.error.message) || `Claude HTTP ${r.status}` });
    const blocks = j.content || [];
    if (check) {
      const ci = (blocks.find(c => c.type === "tool_use" && c.name === "layout_check") || {}).input;
      if (!ci) return res.status(502).json({ error: "CLAUDE_EMPTY", message: "Сверка не вернула ответ" });
      const fx = ci.fix && Array.isArray(ci.fix.walls) && ci.fix.walls.length ? fixUnits(ci.fix) : null;
      return res.status(200).json({ check: { ok: !!ci.ok, problems: Array.isArray(ci.problems) ? ci.problems.map(String) : [], fix: ci.ok ? null : fx }, usage: j.usage || null });
    }
    let input = (blocks.find(c => c.type === "tool_use" && c.name === "kitchen_params") || {}).input;
    if (!input) { // запасной путь: модель ответила текстом — ищем JSON в тексте
      const txt = blocks.filter(c => c.type === "text").map(c => c.text).join("\n");
      const m = txt.match(/\{[\s\S]*\}/); try { input = m ? JSON.parse(m[0]) : null; } catch (e) { input = null; }
      if (input && !input.walls) input = null;
    }
    if (input) input = fixUnits(input);
    if (!input) return res.status(502).json({ error: "CLAUDE_EMPTY", message: `Claude не вернул параметры (stop: ${j.stop_reason || "?"})` });
    return res.status(200).json({ params: input, model: j.model || MODEL, usage: j.usage || null, files: files.map(f => f.name), brain: br ? { v: br.v, rules: br.rules } : null });
  } catch (e) {
    return res.status(504).json({ error: e.name === "AbortError" ? "TIMEOUT" : "NET", message: e.name === "AbortError" ? "Claude думал дольше 55 с — попробуйте ещё раз" : String(e.message || e) });
  } finally { clearTimeout(t); }
};

module.exports._fixUnits = fixUnits;
