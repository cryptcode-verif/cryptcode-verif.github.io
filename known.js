// The issues found in the ngcc candidates, per algorithm, from four sources: the NGCC forum's public comments,
// ngcc.dev's findings, a paper (MechCrypto, ePrint 2026/3050) and our own verification (webapp/known_issues.py). An issue several sources report is one
// issue; the page says for each issue who found it, counts per algorithm and per source, and lists what each source
// found alone. An issue opens to its sources in full, with links to the originals.

const $ = (id) => document.getElementById(id);

function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child !== null && child !== undefined && child !== false)
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// The exported page (known_issues.py export, <html data-static>) has no server behind it: it reads the data from
// data/<family>.json beside it and does not link into the site. It is read by the public, so it words things its own
// way: we are CryptVerify, an issue is a finding (发现) with a type and no severity, and every family has a tab, the
// ones not collected yet empty.
const STATIC = 'static' in document.documentElement.dataset;
const t = (site, exported) => (STATIC ? exported : site);
const US = t('我们', 'CryptVerify');
const WE = t('我们', ' CryptVerify ');  // within a sentence
const ISSUE = t('问题', '发现');
const UNIT = t('个问题', '项发现');

async function api(url) {
  const response = await fetch(url);
  const body = await response.json().catch(() => ({}));
  if (response.status === 401 && !STATIC) location.href = '/user?next=known-issues';
  if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
  return body;
}

// source: all | forum | ngcc | paper | ours; overlap: any | only (found by that source alone) | shared (by several sources).
const view = {data: null, family: new URLSearchParams(location.search).get('family') || 'hash', source: 'all',
              overlap: 'any', severity: '*', scope: '*', missed: '*', query: '', open: new Set()};

const SOURCES = ['forum', 'ngcc', 'paper', 'ours'];
const SOURCE_LABEL = {forum: '论坛', ngcc: 'ngcc.dev', paper: '论文', ours: US};
const LAYER_LABEL = {Design: '设计', Implementation: '实现', 'Side-channel': '侧信道'};
const SEVERITY_LABEL = {Critical: '严重', High: '高', Medium: '中', Low: '低', Info: '信息'};
const SEVERITY_TONE = {Critical: 'critical', High: 'high', Medium: 'medium', Low: 'low', Info: 'info'};
const STATUS_LABEL = {Confirmed: '已确认', Probable: '很可能', Lead: '线索', 'Proof gap': '证明缺口', Withdrawn: '已撤回'};
const STATUS_HINT = {
  Confirmed: 'ngcc.dev：缺陷与攻击都已确认', Probable: 'ngcc.dev：缺陷已确认，攻击尚未完整推出',
  Lead: 'ngcc.dev：启发式线索，尚未实例化', 'Proof gap': 'ngcc.dev：证明不支持所声称的结论（本身不是攻击）',
  Withdrawn: 'ngcc.dev：已撤回，不计为有效' + ISSUE,
};
const VERIFICATION = {runtime: '可运行的复现程序', static: '静态检查', 'runtime+static': '复现程序与静态检查', review: '人工审阅（没有自动化验证）'};
const MISSED_HINT = {
  constraint: '证明固定了合法的摘要长度和一个消息长度；非法或其他摘要长度、接近 2^64 或 GiB 量级的消息长度不在其中。',
  resource: 'SAW 的内存模型里分配不会失败；证明不检查内存是否释放，也只看单线程的一次调用。',
  unverified: '只验证参考 C 实现；优化与 AVX 路径、RTL、附加实现、测试驱动和构建配置不在其中。',
  doc_text: '笔误、说明文字、常量来源、安全分析和声明不改变算法的输入输出，等价验证对照不出来。',
  absorbed: '规格通过了 KAT 门并与实现一致，文档里另一处矛盾或未说明的地方没有被记录成发现。',
  recorded: t('验证过程其实记录了这个问题，但该项目的问题报告没有整理完成，所以没有列为我们的发现。',
              '验证过程其实记录了这一项，但该算法的发现报告没有整理完成，所以没有列为 CryptVerify 的发现。'),
  version: WE.trimStart() + '验证的代码与被报告的版本不同，缺陷在其中已修复。',
  dead: '等价性证明只看实际执行的代码。',
  pending: `新出现的${ISSUE}，原因还没有写。`,
};
const RESPONSE_TONE = {confirmed: 'warn', fix_proposed: 'ok', disputed: 'fail', replied: 'none', none: 'none'};

const foundBy = (issue, source) => issue.found_by.includes(source);
const alone = (issue, source) => issue.found_by.length === 1 && issue.found_by[0] === source;
const shared = (issue) => issue.found_by.length > 1;
const isPublic = (issue) => issue.found_by.some((source) => source !== 'ours');
const dateTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', {hour12: false});
};
const rank = (severity) => { const index = view.data.severities.indexOf(severity); return index < 0 ? 99 : index; };
const slug = (name) => name.replace(/[^A-Za-z0-9]+/g, '-');
const allIssues = () => view.data.candidates.flatMap((row) => row.issues);

function badge(text, tone, title) {
  return el('span', {class: `badge ${tone}`, title}, text);
}

function severityBadge(severity, ratedBy = 'ngcc') {
  if (!severity) return el('span', {class: 'none-mark', title: 'ngcc.dev 和论文都没有给这个问题评级'}, '—');
  return badge(SEVERITY_LABEL[severity] ?? severity, `sev ${SEVERITY_TONE[severity] || ''}${ratedBy === 'paper' ? ' by-paper' : ''}`,
               ratedBy === 'paper' ? `论文（MechCrypto）的评级：${severity}；ngcc.dev 没有评级` : `ngcc.dev 评级：${severity}`);
}

function haystack(row, issue) {
  return [row.name, row.niccs_title, issue.title, issue.summary, issue.affected, issue.response_note,
          ...issue.findings.flatMap((item) => [item.id, item.title, item.text]),
          ...issue.messages.flatMap((item) => [item.author, item.text]),
          ...issue.notes.flatMap((item) => [item.id, item.title, item.summary]),
          ...issue.papers.flatMap((item) => [item.id, item.result, item.scope]),
          ...issue.ours.flatMap((item) => [item.title, item.type_label, item.text])].join('\n').toLowerCase();
}

function visible(row, issue) {
  if (view.source !== 'all') {
    if (!foundBy(issue, view.source)) return false;
    if (view.overlap === 'only' && !alone(issue, view.source)) return false;
  } else if (view.overlap === 'only' && shared(issue)) return false;
  if (view.overlap === 'shared' && !shared(issue)) return false;
  if (view.severity !== '*' && (issue.severity || '') !== view.severity) return false;
  if (view.scope !== '*' && issue.scope !== view.scope) return false;
  if (view.missed !== '*' && (view.missed === 'any' ? !issue.missed : issue.missed?.kind !== view.missed)) return false;
  return !view.query || haystack(row, issue).includes(view.query.toLowerCase());
}

const filtering = () => view.source !== 'all' || view.overlap !== 'any' || view.severity !== '*' || view.scope !== '*'
  || view.missed !== '*' || view.query;
const reset = (changes = {}) => Object.assign(view, {source: 'all', overlap: 'any', severity: '*', scope: '*', missed: '*'}, changes);

function show(source, overlap) {
  reset({source, overlap});
  render();
  $('details-panel').scrollIntoView({behavior: 'smooth', block: 'start'});
}

// A count that filters the details when clicked; a zero is plain text.
function count(value, source, overlap, title) {
  if (!value) return el('span', {class: 'zero'}, '0');
  return el('button', {type: 'button', class: 'link num-link', title, onclick: () => show(source, overlap)}, String(value));
}

// ------------------------------------------------------------------------------------------------ head

function renderHead() {
  const data = view.data;
  $('title').textContent = t(`ngcc 候选算法问题汇总 · ${data.label}`, 'ngcc 候选算法已知发现汇总');
  document.title = t(`候选算法问题汇总 · ${data.label} · CryptVerify`, `ngcc 候选算法已知发现汇总 · ${data.label} · CryptVerify`);
  $('lead').textContent = t(
    '按算法汇总四个来源发现的问题：NGCC 公开评论论坛、ngcc.dev 安全报告、MechCrypto 论文（ePrint 2026/3050）和我们自己的形式化验证。'
    + '同一个问题被多个来源报道时合并为一条，并标明是谁发现的。',
    '按算法汇总四个来源的发现：NGCC 公开评论论坛、ngcc.dev 安全报告、MechCrypto 论文（ePrint 2026/3050）和我们（CryptVerify）的形式化验证。'
    + '同一项发现被多个来源报道时合并为一条，并标明由谁发现。目前收录哈希算法，其他类别的候选算法将陆续更新。');
  const empty = STATIC && !data.candidates.length;  // a family not collected yet
  for (const panel of document.querySelectorAll('main > .panel')) panel.classList.toggle('hidden', empty);
  $('pending')?.classList.toggle('hidden', !empty);
  if ($('pending')) $('pending').textContent = `${data.label}的候选算法尚未整理，后续更新。`;
  const sources = data.sources || {};
  const link = (href, text) => el('a', {href, target: '_blank', rel: 'noopener'}, text);
  const fetched = data.fetched_at ? `抓取于 ${dateTime(data.fetched_at)}` : '尚未抓取';
  const projects = data.candidates.filter((row) => row.ours).length;
  const reports = data.candidates.filter((row) => row.ours?.status === 'done').length;
  $('sources').replaceChildren(
    el('tr', {}, el('th', {}, '论坛'),
      el('td', {}, 'NGCC 第一轮候选算法公开评论。从候选算法列表页 ', link(sources.niccs, sources.niccs),
        ' 找到每个算法的 view comment 讨论串，读取其中全部留言和设计方回复（归档：', link(sources.forum, sources.forum), '）。'),
      el('td', {class: 'when'}, fetched)),
    el('tr', {}, el('th', {}, 'ngcc.dev'),
      el('td', {}, sources.harness ? ['以 GitHub 仓库 ', link(sources.harness, sources.harness), ' 为准：它的', t('问题', ''), '清单 ',
          link(sources.inventory, 'security/vulnerabilities.csv'), t(' 列出全部已发布的问题', ' 列出全部已发布的条目'), '（编号、证据状态、验证方式、标题），各算法目录下是复现代码；',
          t('每条问题的严重程度、范围和正文', '每条的范围和正文'), '取自 ngcc.dev 的报告页（索引 ', link(sources.ngcc, sources.ngcc), '）。',
          `各算法目录下的 ${sources.notes || 'pseudocode.md'}（“Implementation vs specification”一节）记录了他们对照规范与实现时发现的差异和缺陷，其中不少没有${t('问题', '')}编号，这里也逐条列入。`]
        : ['ngcc.dev 安全报告。从索引页 ', link(sources.ngcc, sources.ngcc), ' 进入每个候选算法的报告页，', t('读取每条问题的编号、严重程度、证据状态和正文。', '读取每条的编号、证据状态和正文。')]),
      el('td', {class: 'when'}, fetched)),
    sources.paper ? el('tr', {}, el('th', {}, '论文'),
      el('td', {}, `${sources.paper.title}（`, link(sources.paper.url, sources.paper.url), '）。取自论文的结果仓库 ',
        link(sources.paper.repository, sources.paper.repository), '：results.csv 给出每个候选算法的一条主要结论（', t('严重程度、', ''), '证据状态、层面、一句话结论），各算法目录下有适用范围与条件（README.md）和完整结果（result.pdf）。',
        `${data.candidates.filter((row) => row.paper).length} 个算法有结论。`),
      el('td', {class: 'when'}, fetched)) : null,
    el('tr', {}, el('th', {}, US),
      el('td', {}, t('本平台对各算法做形式化验证时整理的问题报告', 'CryptVerify 对各算法做形式化验证时整理的发现'), '（实现缺陷、文档与实现不一致、文档内部不一致、文档未定义）',
        STATIC ? null : ['，见 ', el('a', {href: '/report'}, '验证报告')],
        t(`。${projects} 个算法有对应项目，其中 ${reports} 个的问题报告已整理完成。`, `。已验证 ${projects} 个算法，其中 ${reports} 个的发现已整理完成。`)),
      el('td', {class: 'when'}, data.exported_at ? `导出于 ${dateTime(data.exported_at)}` : '实时读取项目记录')));
  $('method').textContent = `合并方式：每个算法的论坛留言和 ngcc.dev ${t('问题', '条目')}由模型按内容归并成${ISSUE}并写出中文标题与摘要`
    + (data.merged_at ? `（${dateTime(data.merged_at)}）` : '') + `；${WE}的${ISSUE}再与已公开的逐条比对，同一${t('个问题', '项发现')}并在一起`
    + (data.matched_at ? `（${dateTime(data.matched_at)}）` : '')
    + `；pseudocode.md 的记录和论文的结论由 Claude 阅读后逐条判断，是已有${ISSUE}的并入该${ISSUE}，其余单独成条。`
    + t('严重程度取自 ngcc.dev 的报告页；ngcc.dev 没有评级而论文有结论的，用论文的评级（虚线框），两者都没有的不评级。', '')
    + `展开任一${ISSUE}可看到各来源的原文和链接。`;
  const tabs = data.families.filter((item) => STATIC || item.available);
  $('family-tabs').replaceChildren(...tabs.map((item) => el('button', {type: 'button', role: 'tab',
    'aria-selected': String(item.name === data.family), onclick: () => selectFamily(item.name)}, item.label)));
  $('family-tabs').classList.toggle('hidden', tabs.length < 2);
}

function renderOverview() {
  const data = view.data;
  const issues = allIssues();
  const figure = (value, label, note) => el('div', {class: 'figure'}, el('b', {}, String(value)), el('span', {}, label),
    note ? el('small', {}, note) : null);
  $('figures').replaceChildren(
    figure(data.candidates.length, '候选算法'),
    figure(data.candidates.filter((row) => row.issues.length).length, t('发现问题的算法', '有发现的算法')),
    figure(issues.length, ISSUE, t('多个来源报道的同一问题算一个', '多个来源报道的同一项发现算一条')),
    figure(issues.filter(shared).length, '多个来源都发现'),
    figure(issues.filter((issue) => !shared(issue)).length, '只有一个来源发现'));
  $('by-source').replaceChildren(...SOURCES.map((source) => {
    const found = issues.filter((issue) => foundBy(issue, source));
    const others = SOURCES.filter((name) => name !== source);
    const overlap = others.map((name) => [name, found.filter((issue) => foundBy(issue, name)).length])
      .filter(([, number]) => number).map(([name, number]) => `与${SOURCE_LABEL[name]}重合 ${number}`);
    return el('tr', {},
      el('th', {}, el('span', {class: `dot ${source}`}), SOURCE_LABEL[source]),
      el('td', {class: 'num'}, count(found.length, source, 'any', t(`看${SOURCE_LABEL[source]}发现的全部问题`, `看${SOURCE_LABEL[source]}的全部发现`))),
      el('td', {class: 'num strong'}, count(found.filter((issue) => alone(issue, source)).length, source, 'only',
        t(`看只有${SOURCE_LABEL[source]}发现的问题`, `看只有${SOURCE_LABEL[source]}报道的发现`))),
      el('td', {class: 'num'}, count(found.filter(shared).length, source, 'shared', t(`看${SOURCE_LABEL[source]}与其他来源都发现的问题`, `看${SOURCE_LABEL[source]}与其他来源都报道的发现`))),
      el('td', {class: 'muted'}, overlap.join('，') || '—'));
  }));
}

// The implementation and documentation issues the others found and we did not, by the reason.
function renderMissed() {
  const missed = allIssues().filter((issue) => issue.missed);
  const kinds = Object.entries(view.data.missed).map(([kind, label]) => [kind, label, missed.filter((issue) => issue.missed.kind === kind).length])
    .filter(([, , number]) => number).sort((a, b) => b[2] - a[2]);
  $('missed-lead').textContent = `其他来源发现、而${WE}的验证没有报告的${t('实现与文档问题', '实现与文档层面的发现')}共 ${missed.length} ${t('个', '项')}（设计层面的密码分析和侧信道不是功能等价验证的目标，不在此列）。`
    + `每${t('个问题', '项')}的原因写在它的补充说明里，按原因归类如下；点数字看对应的${ISSUE}。`;
  $('missed').replaceChildren(...kinds.map(([kind, label, number]) => el('tr', {},
    el('th', {}, label), el('td', {class: 'num strong'}, el('button', {type: 'button', class: 'link num-link',
      onclick: () => { reset({missed: kind}); render(); $('details-panel').scrollIntoView({behavior: 'smooth', block: 'start'}); }}, String(number))),
    el('td', {class: 'muted'}, MISSED_HINT[kind] || ''))));
  $('missed-panel').classList.toggle('hidden', !missed.length);
}

function renderAlgorithms() {
  const cells = (issues) => [
    ...SOURCES.map((source, index) => [issues.filter((issue) => foundBy(issue, source)).length, index === 0]),
    ...SOURCES.map((source, index) => [issues.filter((issue) => alone(issue, source)).length, index === 0]),
    [issues.filter(shared).length, true]];
  const number = ([value, first]) => el('td', {class: `num${first ? ' first' : ''}${value ? '' : ' zero'}`}, String(value));
  $('by-algo').replaceChildren(...view.data.candidates.map((row) => {
    const rated = row.issues.filter((issue) => issue.severity).sort((a, b) => rank(a.severity) - rank(b.severity)
      || (a.rated_by === 'paper') - (b.rated_by === 'paper'))[0];
    return el('tr', {},
      el('th', {}, el('a', {href: `#algo-${slug(row.name)}`, title: row.niccs_title, onclick: () => {
        if (filtering()) { reset({query: ''}); $('search').value = ''; render(); }
      }}, row.name)),
      el('td', {class: `num strong${row.issues.length ? '' : ' zero'}`}, String(row.issues.length)),
      cells(row.issues).map(number),
      STATIC ? null : el('td', {}, rated ? severityBadge(rated.severity, rated.rated_by) : el('span', {class: 'none-mark'}, '—')));
  }));
  const issues = allIssues();
  $('by-algo-total').replaceChildren(el('tr', {}, el('th', {}, '合计'),
    el('td', {class: 'num strong'}, String(issues.length)), cells(issues).map(number), STATIC ? null : el('td', {})));
}

function renderFilters() {
  const issues = allIssues();
  const options = (id, key, entries, every) => {
    const select = $(id);
    select.replaceChildren(el('option', {value: '*'}, every), ...entries
      .map(([value, label]) => [value, label, issues.filter((issue) => (issue[key] || '') === value).length])
      .filter(([, , number]) => number).map(([value, label, number]) => el('option', {value}, `${label}（${number}）`)));
    select.value = view[key];
  };
  if (!STATIC) options('severity-filter', 'severity', [...view.data.severities.map((value) => [value, `${SEVERITY_LABEL[value]} · ${value}`]),
                                                       ['', '没有评级']], '全部严重程度');
  options('scope-filter', 'scope', Object.entries(view.data.scopes), t('全部范围', '全部类型'));
  const missed = issues.filter((issue) => issue.missed);
  $('missed-filter').replaceChildren(el('option', {value: '*'}, '不按未发现原因筛选'),
    el('option', {value: 'any'}, `${WE}未发现的${t('实现与文档问题', '实现与文档层面的发现')}（${missed.length}）`),
    ...Object.entries(view.data.missed).map(([kind, label]) => [kind, label, missed.filter((issue) => issue.missed.kind === kind).length])
      .filter(([, , number]) => number).map(([kind, label, number]) => el('option', {value: kind}, `未发现原因：${label}（${number}）`)));
  $('missed-filter').value = view.missed;
  for (const button of $('source-filter').querySelectorAll('button'))
    button.setAttribute('aria-selected', String(button.dataset.source === view.source));
  for (const button of $('overlap-filter').querySelectorAll('button'))
    button.setAttribute('aria-selected', String(button.dataset.overlap === view.overlap));
}

// ------------------------------------------------------------------------------------------------ issues

function sourceCells(issue) {
  const stop = (event) => event.stopPropagation();
  return [
    el('td', {class: 'src'}, issue.messages.length
      ? el('span', {class: 'found forum', title: `论坛 ${issue.messages.length} 条留言`}, '●', el('small', {}, `${issue.messages.length} 条`)) : null),
    el('td', {class: 'src'}, issue.findings.length || issue.notes.length
      ? el('span', {class: 'found ngcc'}, '●', issue.findings.map((item) =>
          el('a', {href: item.url, target: '_blank', rel: 'noopener', class: 'mono', title: item.title, onclick: stop}, item.id)),
          issue.notes.length ? el('a', {href: issue.notes[0].url, target: '_blank', rel: 'noopener', onclick: stop,
            title: `ngcc-harness 的 pseudocode.md 记录了这${t('个问题', '项发现')}${issue.findings.length ? '' : t('，没有问题编号', '，没有编号')}`},
            el('small', {}, 'pseudocode.md')) : null) : null),
    el('td', {class: 'src'}, issue.papers.length
      ? el('span', {class: 'found paper', title: issue.papers.map((item) => item.result).join('；')}, '●',
          issue.papers.map((item) => el('a', {href: item.pdf, target: '_blank', rel: 'noopener', onclick: stop},
            el('small', {}, `${STATIC ? '' : `${SEVERITY_LABEL[item.severity] || item.severity} · `}${STATUS_LABEL[item.status] || item.status}`)))) : null),
    el('td', {class: 'src'}, issue.ours.length
      ? el('span', {class: 'found ours', title: issue.ours.map((item) => item.title).join('；')}, '●',
          el('small', {}, [...new Set(issue.ours.map((item) => item.type_label))].join('、'))) : null)];
}

function responseCell(issue) {
  if (!isPublic(issue))
    return el('span', {class: 'muted small', title: `只有${WE}发现，论坛、ngcc.dev 和论文都没有报道`}, '尚未公开');
  const label = view.data.responses[issue.response] || issue.response;
  return badge(label, RESPONSE_TONE[issue.response] || 'none', issue.response_note || undefined);
}

function facts(rows) {
  return el('dl', {class: 'facts'}, rows.filter(([, value]) => value)
    .flatMap(([label, value]) => [el('dt', {}, label), el('dd', {}, value)]));
}

function markdown(text, kind = 'source-text') {
  const box = el('div', {class: kind});
  if (window.renderMarkdown) window.renderMarkdown(text || '', box);
  else box.textContent = text || '';
  return box;
}

function findingBlock(item) {
  return el('article', {class: 'source ngcc'},
    el('header', {}, el('span', {class: 'source-kind'}, 'ngcc.dev'),
      el('a', {href: item.url, target: '_blank', rel: 'noopener'}, `${item.id}: ${item.title} ↗`),
      item.harness ? el('a', {href: item.harness, target: '_blank', rel: 'noopener'}, '复现代码（ngcc-harness）↗') : null),
    item.inventory === false ? el('p', {class: 'match-note'}, `这条只在 ngcc.dev 报告页上，ngcc-harness 的${t('问题', '')}清单里没有。`) : null,
    item.inventory && !item.text ? el('p', {class: 'match-note'}, `ngcc-harness 的${t('问题', '')}清单里有这条，ngcc.dev 报告页上还没有正文。`) : null,
    facts([['严重程度', !STATIC && item.severity], ['范围', item.scope],
           ['状态', item.status && `${STATUS_LABEL[item.status] || item.status}（${STATUS_HINT[item.status] || item.status}）`],
           ['验证方式', VERIFICATION[item.verification] || item.verification],
           ['影响', item.affected], ['发现难度', item.discovery], ['利用条件', item.exploitation],
           ['报告者', item.credit], ['日期', item.date]]),
    item.text ? el('details', {class: 'original'}, el('summary', {}, '原文'), markdown(item.text)) : null);
}

function noteBlock(item) {
  return el('article', {class: 'source ngcc'},
    el('header', {}, el('span', {class: 'source-kind'}, 'ngcc-harness'), el('b', {}, item.title),
      el('a', {href: item.url, target: '_blank', rel: 'noopener'}, 'pseudocode.md ↗')),
    el('p', {class: 'match-note'}, '摘自该算法 pseudocode.md 的“Implementation vs specification”一节，中文为整理后的转述。'),
    markdown(item.summary, 'summary'));
}

function paperBlock(item) {
  const paper = view.data.sources.paper || {};
  return el('article', {class: 'source paper'},
    el('header', {}, el('span', {class: 'source-kind'}, '论文'), el('b', {}, 'MechCrypto · ePrint 2026/3050'),
      el('a', {href: item.pdf, target: '_blank', rel: 'noopener'}, `${item.id} result.pdf ↗`),
      el('a', {href: item.url, target: '_blank', rel: 'noopener'}, '结果目录 ↗'),
      paper.url ? el('a', {href: paper.url, target: '_blank', rel: 'noopener'}, '论文 ↗') : null),
    facts([['结论', item.result], ['适用范围与条件', item.scope], ['严重程度', !STATIC && item.severity],
           ['证据状态', STATUS_LABEL[item.status] || item.status], ['层面', LAYER_LABEL[item.layer] || item.layer]]),
    el('p', {class: 'match-note'}, '论文对每个候选算法只给出一条主要结论，以上为结果仓库的原文。'));
}

function messageBlock(item, row) {
  const elsewhere = item.thread && item.thread !== row.name;
  return el('article', {class: `source forum level-${Math.min(item.level || 1, 4)}`},
    el('header', {}, el('span', {class: 'source-kind'}, '论坛'),
      el('b', {}, item.author || '匿名'), el('span', {class: 'muted'}, item.date || ''),
      item.repeats > 1 ? el('span', {class: 'muted'}, `（同一内容发了 ${item.repeats} 次）`) : null,
      item.parent && item.level > 1 ? el('span', {class: 'muted'}, '回复') : null,
      elsewhere ? el('span', {class: 'muted'}, `（发在 ${item.thread} 的讨论串）`) : null,
      el('a', {href: item.url, target: '_blank', rel: 'noopener'}, '原帖 ↗')),
    item.attachments?.length ? el('p', {class: 'attachments'}, '附件：', item.attachments.map((file, index) =>
      [index ? '、' : '', el('a', {href: file.url, target: '_blank', rel: 'noopener'}, file.name)])) : null,
    el('details', {class: 'original', open: (item.text || '').length < 900 || undefined}, el('summary', {}, '原文'), markdown(item.text)));
}

function oursBlock(item, row) {
  const project = row.ours?.project;
  return el('article', {class: 'source ours'},
    el('header', {}, el('span', {class: 'source-kind'}, US), badge(item.type_label, 'ours'), el('b', {}, item.title),
      project && !STATIC ? el('a', {href: `/user?project=${encodeURIComponent(project.id)}`, target: '_blank', rel: 'noopener'},
                   `项目 ${project.name} ↗`) : null),
    item.match_note ? el('p', {class: 'match-note'}, `${t('与已公开问题是同一个问题', '与已公开的发现是同一项')}：${item.match_note}`) : null,
    el('details', {class: 'original', open: true}, el('summary', {}, t('问题报告', '发现报告')), markdown(item.text)));
}

function issueDetail(row, issue) {
  return el('tr', {class: 'detail'}, el('td', {colspan: String((STATIC ? 3 : 4) + SOURCES.length)}, el('div', {class: 'issue-detail'},
    el('section', {class: 'analysis'},
      issue.summary ? markdown(issue.summary, 'summary') : el('p', {class: 'muted'}, `这条${ISSUE}还没有经过合并，下面是原文。`),
      facts([['影响范围', issue.affected],
             ['发现来源', issue.found_by.map((source) => SOURCE_LABEL[source]).join('、')],
             ['证据状态', (issue.status || []).map((status) => STATUS_LABEL[status] || status).join('、')],
             isPublic(issue) ? ['设计方回应', issue.response_note ? `${view.data.responses[issue.response]}：${issue.response_note}`
                                                        : view.data.responses[issue.response]] : ['设计方回应', '尚未公开，设计方未知']])),
    issue.missed ? el('section', {class: 'missed'}, el('h4', {}, `补充说明：${WE}的验证为什么没有发现`),
      el('p', {}, badge(issue.missed.label, issue.missed.kind === 'recorded' ? 'warn' : 'none'),
        issue.missed.reason || `这${t('个问题', '项发现')}是新出现的，原因还没有分析。`)) : null,
    issue.messages.length ? el('section', {}, el('h4', {}, `论坛（${issue.messages.length} 条留言）`),
      issue.messages.map((item) => messageBlock(item, row))) : null,
    issue.findings.length || issue.notes.length ? el('section', {},
      el('h4', {}, 'ngcc.dev（' + [issue.findings.length ? `${t('问题', '')}清单 ${issue.findings.length} 条` : '',
                                  issue.notes.length ? `pseudocode.md 记录 ${issue.notes.length} 条` : ''].filter(Boolean).join('，') + '）'),
      issue.findings.map(findingBlock), issue.notes.map(noteBlock)) : null,
    issue.papers.length ? el('section', {}, el('h4', {}, '论文（MechCrypto）'), issue.papers.map(paperBlock)) : null,
    issue.ours.length ? el('section', {}, el('h4', {}, `${WE}的验证（${issue.ours.length} 条）`),
      issue.ours.map((item) => oursBlock(item, row))) : null)));
}

function issueRows(row, issues) {
  return issues.flatMap((issue) => {
    const id = `${row.name}:${issue.ref}`;
    const open = view.open.has(id);
    const toggle = () => { if (view.open.has(id)) view.open.delete(id); else view.open.add(id); renderDetails(); };
    const line = el('tr', {class: `row${open ? ' open' : ''}`, tabindex: '0', 'aria-expanded': String(open), onclick: toggle,
                           onkeydown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); } }},
      el('td', {class: 'issue'}, el('b', {}, issue.title),
        issue.affected ? el('span', {class: 'sub'}, issue.affected) : null,
        issue.unhandled ? el('span', {class: 'sub'}, '未经合并，按来源原样列出') : null,
        issue.missed ? el('span', {class: 'sub missed-tag', title: issue.missed.reason}, `${WE}未发现：${issue.missed.label}`) : null),
      el('td', {class: 'scope'}, view.data.scopes[issue.scope] || issue.scope),
      STATIC ? null : el('td', {}, severityBadge(issue.severity, issue.rated_by)),
      sourceCells(issue),
      el('td', {}, responseCell(issue)));
    return open ? [line, issueDetail(row, issue)] : [line];
  });
}

function candidateSection(row) {
  const issues = row.issues.filter((issue) => visible(row, issue));
  if (filtering() && !issues.length) return null;
  const ours = row.ours;
  const notes = [];
  if (row.pending) notes.push('论坛与 ngcc.dev 的条目尚未合并，按来源逐条列出');
  else if (row.stale) notes.push('论坛或 ngcc.dev 有更新，尚未重新合并：新增的条目逐条列在后面');
  if (row.error) notes.push(`上次合并失败：${row.error}`);
  if (row.notes_stale) notes.push('ngcc-harness 的 pseudocode.md 有更新，其中的记录尚未重新整理');
  if (row.paper_stale) notes.push('论文结果仓库中这个算法的结论有更新，尚未重新判断它对应哪' + UNIT);
  if (!ours) notes.push(t('我们没有验证这个算法的项目', 'CryptVerify 尚未验证这个算法'));
  else if (ours.status !== 'done')
    notes.push(`${t('我们这个项目的问题报告', 'CryptVerify 对这个算法的发现')}没有整理完成${ours.records ? `（各环节有 ${ours.records} 条原始记录，未经核对）` : ''}，${WE}的发现未列入`);
  else if (ours.issues && !ours.compared && row.issues.some(isPublic))
    notes.push(ours.compare_error ? `${WE}的${ISSUE}与已公开${ISSUE}的比对失败：${ours.compare_error}`
      : `${WE}的${ISSUE}还没有与已公开的${ISSUE}比对，可能有重复列出的`);
  const by = (source) => row.issues.filter((issue) => foundBy(issue, source)).length;
  return el('section', {class: 'candidate', id: `algo-${slug(row.name)}`},
    el('header', {class: 'candidate-head'},
      el('h3', {}, row.name), row.niccs_title !== row.name ? el('span', {class: 'muted small'}, row.niccs_title) : null,
      el('span', {class: 'spacer'}),
      el('span', {class: 'muted small'}, `${row.issues.length} ${UNIT}：${SOURCES.map((source) => `${SOURCE_LABEL[source]} ${by(source)}`).join(' · ')}`),
      row.forum_url ? el('a', {class: 'nav-link', href: row.forum_url, target: '_blank', rel: 'noopener'}, '论坛讨论串 ↗') : null,
      row.ngcc_url ? el('a', {class: 'nav-link', href: row.ngcc_url, target: '_blank', rel: 'noopener'}, `ngcc.dev ${row.ngcc_page || ''} ↗`) : null,
      row.notes_url ? el('a', {class: 'nav-link', href: row.notes_url, target: '_blank', rel: 'noopener'}, 'pseudocode.md ↗') : null,
      row.paper ? el('a', {class: 'nav-link', href: row.paper.url, target: '_blank', rel: 'noopener'}, '论文结果 ↗') : null,
      row.project && !STATIC ? el('a', {class: 'nav-link', href: `/user?project=${encodeURIComponent(row.project.id)}`, target: '_blank',
                             rel: 'noopener', title: `我们的项目“${row.project.name}”`}, '我们的项目 ↗') : null),
    notes.length ? el('p', {class: 'candidate-note'}, notes.join('；')) : null,
    issues.length ? el('div', {class: 'table-wrap'}, el('table', {class: 'issues'},
      el('thead', {}, el('tr', {}, el('th', {}, ISSUE), el('th', {}, t('范围', '类型')), STATIC ? null : el('th', {}, '严重程度'),
        SOURCES.map((source) => el('th', {class: 'src'}, SOURCE_LABEL[source])), el('th', {}, '设计方回应'))),
      el('tbody', {}, issueRows(row, issues)))) : el('p', {class: 'muted small'}, t('各来源都没有发现问题。', '各来源都没有发现。')),
    !filtering() && row.other.length ? el('details', {class: 'other'},
      el('summary', {}, `${t('不属于问题报告', '不属于发现')}的论坛留言（${row.other.reduce((sum, item) => sum + item.messages.length, 0)} 条）`),
      row.other.map((item) => el('div', {class: 'other-group'}, el('p', {class: 'muted'}, item.note),
        item.messages.map((message) => messageBlock(message, row))))) : null);
}

function renderDetails() {
  const sections = view.data.candidates.map(candidateSection).filter(Boolean);
  $('candidates').replaceChildren(...sections);
  const total = allIssues().length;
  const shown = view.data.candidates.reduce((sum, row) => sum + row.issues.filter((issue) => visible(row, issue)).length, 0);
  const what = view.source === 'all'
    ? {any: '', only: t('只有一个来源发现的问题', '只有一个来源报道的发现'), shared: t('多个来源都发现的问题', '多个来源都报道的发现')}[view.overlap]
    : {any: t(`${SOURCE_LABEL[view.source]}发现的问题`, `${SOURCE_LABEL[view.source]}的发现`),
       only: t(`只有${SOURCE_LABEL[view.source]}发现的问题`, `只有${SOURCE_LABEL[view.source]}报道的发现`),
       shared: t(`${SOURCE_LABEL[view.source]}与其他来源都发现的问题`, `${SOURCE_LABEL[view.source]}与其他来源都报道的发现`)}[view.overlap];
  $('shown').replaceChildren(...[`${what ? `${what}：` : ''}显示 ${shown} / ${total} ${UNIT}，${sections.length} 个算法。点一行展开各来源的原文。`,
    filtering() ? el('button', {type: 'button', class: 'link', onclick: () => {
      reset({query: ''}); $('search').value = ''; render();
    }}, ' 清除筛选') : null].filter(Boolean));
  $('empty').classList.toggle('hidden', sections.length > 0);
}

function render() {
  renderHead();
  renderOverview();
  renderMissed();
  renderAlgorithms();
  renderFilters();
  renderDetails();
}

async function selectFamily(name) {
  view.family = name;
  const query = new URLSearchParams(location.search);
  query.set('family', name);
  history.replaceState(null, '', `?${query}${location.hash}`);
  view.data = await api(STATIC ? `data/${encodeURIComponent(name)}.json` : `/api/known-issues?family=${encodeURIComponent(name)}`);
  render();
}

$('source-filter').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-source]');
  if (!button) return;
  view.source = button.dataset.source;
  render();
});
$('overlap-filter').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-overlap]');
  if (!button) return;
  view.overlap = button.dataset.overlap;
  render();
});
$('severity-filter').addEventListener('change', (event) => { view.severity = event.target.value; render(); });
$('scope-filter').addEventListener('change', (event) => { view.scope = event.target.value; render(); });
$('missed-filter').addEventListener('change', (event) => { view.missed = event.target.value; render(); });
let typing;
$('search').addEventListener('input', (event) => {
  clearTimeout(typing);
  typing = setTimeout(() => { view.query = event.target.value.trim(); renderFilters(); renderDetails(); }, 150);
});

selectFamily(view.family).then(() => {
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}).catch((error) => { $('lead').textContent = `读取失败：${error.message}`; });
