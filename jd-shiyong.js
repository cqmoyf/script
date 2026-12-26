/**************************************
脚本名称：京东试用（单文件版，参照 LH.js 的 Env 与防风控结构整合）
脚本作者：@cqmoyf
版本：v2.1.0（修复 apiPost Cookie 冲突、Rewrite 放行，强化前置智能跳过与风控熔断）

⚠️免责声明
------------------------------------------
1、此脚本仅用于学习研究，不保证其合法性、准确性、有效性，请根据情况自行判断，本人对此不承担任何保证责任。
2、请勿将此脚本用于任何商业或非法目的，若违反规定请自行对此负责。
3、此脚本不代登录、不绕过验证码与风控；遇腾讯/京东验证、频繁、登录失效即停止、冷却并通知。
4、中选后按原技能规则：需 0.01 元领取，可能 6 元运费，并需 30 天内提交试用报告。
5、所有直接或间接使用、查看此脚本的人均应该仔细阅读本声明。

配置方式：
  1) 推荐：在 BoxJS 订阅 https://raw.githubusercontent.com/cqmoyf/script/main/cqmoyf.boxjs.json 可视化配置；
  2) 或修改下方 DEFAULT_CONFIG / 用 JSON 写入 $prefs['jd_shiyong_config']；
  3) Cookie：把本文件同时配置为 QX rewrite 的 script-request-header 与 task_local，
     在京东 App 打开试用页刷新即可自动抓取合并到 $prefs['jd_shiyong_cookie']；
     也可手动 $prefs.setValueForKey('你的Cookie', 'jd_shiyong_cookie')。

Quantumult X 配置片段（合并进你的配置）：
[task_local]
# 错峰定时（脚本内置今日达上限/额度耗尽/风控冷却前置 0 请求跳过，避免高频打点）
17 9,12,15,18,21 * * 1,3,5 https://raw.githubusercontent.com/cqmoyf/script/main/jd-shiyong.js, tag=京东试用, enabled=true
38 8,11,14,17,20 * * 2,4,6,0 https://raw.githubusercontent.com/cqmoyf/script/main/jd-shiyong.js, tag=京东试用, enabled=true

[filter_local]
# 确保京东域名走国内直连，避免代理/海外 IP 触发风控或黑号
HOST-SUFFIX, jd.com, DIRECT

[rewrite_local]
# 仅精准匹配试用相关接口与活动页，避免拦截全站接口造成性能损耗与 Cookie 膨胀
^https?://api\.m\.jd\.com/client\.action\?.*functionId=try_ url script-request-header https://raw.githubusercontent.com/cqmoyf/script/main/jd-shiyong.js
^https?://prodev\.m\.jd\.com/mall/active/3C751WNneAUaZ8Lw8xYN7cbSE8gm url script-request-header https://raw.githubusercontent.com/cqmoyf/script/main/jd-shiyong.js

[mitm]
hostname = api.m.jd.com, prodev.m.jd.com
******************************************/

const $ = new Env("京东试用");
const ckName = "jd_shiyong_cookie";
const UA_KEY = "jd_shiyong_ua";
const CONFIG_KEY = "jd_shiyong_config";
const STATE_KEY = "jd_shiyong_state";
// notify（Node 环境容错加载 sendNotify，QX 为 null）
const notify = $.isNode() ? (() => { try { return require('./sendNotify'); } catch (e) { return null; } })() : null;
$.notifyMsg = [];
const _rawDebug = $.isNode()
  ? process.env.IS_DEBUG
  : (($.getdata('jd_shiyong_is_debug') !== null && $.getdata('jd_shiyong_is_debug') !== undefined && $.getdata('jd_shiyong_is_debug') !== '') ? $.getdata('jd_shiyong_is_debug') : $.getdata('is_debug'));
$.is_debug = String(_rawDebug || 'false').trim().toLowerCase() === 'true' ? 'true' : 'false';
$.doFlag = { "true": "✅", "false": "⛔️" };
$.ckStatus = true;
$.title = "";
$.avatar = "";

const VERSION = '2.2.0';
const TRIAL_PAGE_URL = 'https://prodev.m.jd.com/mall/active/3C751WNneAUaZ8Lw8xYN7cbSE8gm/index.html?activityId=503763043';
const MY_TRIAL_RECORD_URL = 'https://pro.m.jd.com/mall/active/4BiNPa95F4Kynuuu1yLj8GtWMLqi/index.html';
const DEFAULT_UA = 'jdapp;iPhone;13.6.1;;;M/5.0;appBuild/169610;jdSupportDarkMode/0;ef/1;Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148;supportJDSHWK/1;';
const DEFAULT_CONFIG = {
  // 白名单关键词（留空 [] 即黑名单模式：放行全部商品，仅排除命中 excludes 的商品；若填写则仅放行命中白名单的商品）
  keywords: [],
  // 黑名单排除词（命中任一即剔除，不区分大小写）
  excludes: [
    '酒柜', '酒杯', '酒具', '醒酒器', '酒糟',
    '幼儿园', '教程', '英语', '辅导', '培训', '孩子', '小学',
    '成人用品', '套套', '情趣', '自慰', '阳具', '飞机杯', '男士用品', '女士用品',
    '内衣', '高潮', '避孕', '乳腺', '肛塞', '肛门', '宝宝', '芭比', '娃娃',
    '男用', '女用', '神油', '足力健', '老年', '老人', '宠物', '饲料',
    '丝袜', '黑丝', '磨脚', '脚皮', '除臭', '性感', '内裤', '跳蛋',
    '安全套', '龟头', '阴道', '阴部', '手机卡', '电话卡', '流量卡', '习题', '试卷'
  ],
  // 价格带（京东价 jdPrice，元）；0 表示不限制
  minPrice: 100,
  maxPrice: 0,
  // 品类优先级（分类见 CATEGORY_RULES）
  priority: ['酒', '茶', '香水', '数码', '电器'],
  // 中签率下限（名额/(名额+已申请)），0 表示不限制
  minWinRate: 0,
  // 申请人数/名额 上限，0 表示不限制
  maxApplicantsPerQuota: 0,
  // 是否真的提交申请；false 只读巡检推送
  autoApply: true,
  // 每轮最多申请笔数（1~5）；默认 1，避免 QX 单次执行超时
  maxPerRun: 1,
  // 每轮最多查多少次 try_detail
  maxDetailChecks: 6,
  // 两次申请之间的最短间隔（秒）
  minIntervalSec: 35,
  // 触发风控/频繁/验证后的熔断冷却时长（分钟）
  riskCooldownMin: 120,
  // 圈X 环境下是否在请求层强制指定 policy: 'DIRECT'（防止全局代理误伤）
  forceDirect: true,
  // 无符合条件商品时是否推送通知（默认 false，避免频繁弹窗轰炸）
  notifyOnEmpty: false,
  // 接受需付 1 分钱以外的商品（默认不接受）
  acceptPaid: false,
  // 接受需付运费的试用（技能记录：部分中选领取需 6 元运费）
  acceptFreight: true,
  // 接受 PLUS 专享（用户是 PLUS）
  acceptPlus: true,
  // 接受需关注店铺（若 detail 的 taskInfo.eligible 为 true 才行）
  acceptFollow: true,
  // 接受需注册店铺会员的试用（false 时：已入会店铺仍放行，未入会则前置跳过）
  acceptMember: false,
  // 发现高价值未入会商品时是否推送提醒并附带直达开卡链接（每个商品仅提醒一次，手动入会后下轮可自动申请）
  notifyHighValueMember: true,
  // 高价值未入会商品提醒的价格下限（元，0 表示不限价格）
  memberNotifyMinPrice: 200,
  // 接受红档条件（需助力/享值/种草等，默认不接受）
  acceptAllRequirements: false,
  // 是否同步「申请中」列表并在开奖变动时推送提醒（免 h5st，通过我的试用记录页 SSR 实现）
  trackApplying: true,
  // 同步「申请中」列表的最短间隔（分钟），默认 120 分钟（0 表示每次运行都同步）
  trackIntervalMin: 120,
  // 可选：手动填 Cookie（一般用 rewrite 自动抓）
  cookie: ''
};

// 抓包保存时优先保留的核心 Cookie 字段（防止长期合并杂项导致 Cookie 膨胀超限）
const CORE_COOKIE_KEYS = new Set([
  'pt_key', 'pt_pin', 'thor', 'pin', 'wskey', 'whwswswws', 'unionwsws', 'sdtoken',
  'shshshfpa', 'shshshfpb', 'shshshfpx', 'pwdt_id', 'sid', 'jcap_dvzw_cn',
  '3AB9D23F7A4B3C9B', '3AB9D23F7A4B3CSS', 'mba_muid', 'mba_sid', 'unpl'
]);

const CATEGORY_RULES = {
  '酒': ['酒', '白酒', '黄酒', '红酒', '葡萄酒', '威士忌', '啤酒', '果酒', '酱香', '浓香', '清香', '干邑', '白兰地', '伏特加', '朗姆', '清酒', '梅酒', '起泡', '香槟', '特曲', '五粮液', '茅台'],
  '茶': ['茶', '龙井', '普洱', '铁观音', '红茶', '绿茶', '乌龙', '白茶', '花茶', '大红袍', '毛尖', '碧螺春', '单丛', '岩茶'],
  '香水': ['香水', '香氛', '淡香', '浓香精', 'EDP', 'EDT', '古龙水', '香膏', '试用香'],
  '数码': ['手机', '耳机', '耳麦', '充电', '数据线', '键盘', '鼠标', '音箱', '摄像头', '显示器', '平板', '路由器', '硬盘', 'U盘', '相机', '手表', '手环', '游戏机', '投影', '麦克风', '充电宝', '移动电源'],
  '电器': ['电水壶', '剃须刀', '牙刷', '吹风', '风扇', '加湿', '净化', '扫地', '吸尘', '咖啡机', '破壁', '空气炸', '电饭', '电磁炉', '微波', '烤箱', '挂烫', '洗衣机', '冰箱', '空调', '电视', '灯具', '插排', '电熨斗', '暖风机']
};
const CATEGORY_VETO = {
  '茶': ['口红', '唇釉', '唇膏', '唇泥', '眼影', '腮红', '粉底', '香水', '洗发', '沐浴'],
  '酒': ['酒柜', '酒具', '酒杯', '醒酒器', '酒糟'],
  '香水': ['香水瓶', '香水礼盒空']
};
const REQ_NAMES = {1: '无门槛', 2: '需关注店铺', 6: '需助力', 7: 'PLUS专享', 9: '需享值', 11: '需会员', 12: '需种草'};

function toNumber(v, def) {
  var n = Number(v);
  return (v === null || v === undefined || v === '' || !isFinite(n)) ? def : n;
}

function toBool(v, def) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  if (v === null || v === undefined) return def;
  var s = String(v).trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true;
  if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
  return def;
}

function getBoxVal(key) {
  try { return $.getdata(key); } catch (e) { return null; }
}

function toList(v) {
  if (Array.isArray(v)) {
    return v.filter(function (x) { return x !== null && x !== undefined && String(x).trim() !== ''; })
      .map(function (x) { return String(x).trim(); });
  }
  if (typeof v === 'string') {
    return v.split(/[,，;；\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  return [];
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function loadConfig() {
  var cfg = {};
  var keys = Object.keys(DEFAULT_CONFIG);
  for (var i = 0; i < keys.length; i++) cfg[keys[i]] = DEFAULT_CONFIG[keys[i]];
  // 1) 兼容旧版 JSON 整体配置（jd_shiyong_config）
  var raw = getBoxVal(CONFIG_KEY);
  if (raw) {
    try {
      var user = JSON.parse(raw);
      for (var k in user) {
        if (Object.prototype.hasOwnProperty.call(user, k)) cfg[k] = user[k];
      }
    } catch (e) {
      $.log('[jd-shiyong] jd_shiyong_config 解析失败，用脚本内默认配置: ' + e);
    }
  }
  // 2) 读取 BoxJS 独立可视化设置项（优先级高于 JSON 与默认值）
  var boxListKeys = ['keywords', 'excludes', 'priority'];
  for (var li = 0; li < boxListKeys.length; li++) {
    var lf = boxListKeys[li];
    var lv = getBoxVal('jd_shiyong_' + lf);
    if (lv !== null && lv !== undefined) cfg[lf] = lv;
  }
  var boxNumKeys = ['minPrice', 'maxPrice', 'minWinRate', 'maxApplicantsPerQuota', 'maxPerRun', 'maxDetailChecks', 'minIntervalSec', 'riskCooldownMin', 'trackIntervalMin', 'memberNotifyMinPrice'];
  for (var ni = 0; ni < boxNumKeys.length; ni++) {
    var nf = boxNumKeys[ni];
    var nv = getBoxVal('jd_shiyong_' + nf);
    if (nv !== null && nv !== undefined && String(nv).trim() !== '') cfg[nf] = nv;
  }
  var boxBoolKeys = ['autoApply', 'acceptPaid', 'acceptFreight', 'acceptPlus', 'acceptFollow', 'acceptMember', 'acceptAllRequirements', 'notifyOnEmpty', 'forceDirect', 'trackApplying', 'notifyHighValueMember'];
  for (var bi = 0; bi < boxBoolKeys.length; bi++) {
    var bf = boxBoolKeys[bi];
    var bv = getBoxVal('jd_shiyong_' + bf);
    if (bv !== null && bv !== undefined && String(bv).trim() !== '') cfg[bf] = bv;
  }

  cfg.keywords = toList(cfg.keywords);
  cfg.excludes = toList(cfg.excludes);
  cfg.priority = toList(cfg.priority);
  cfg.minPrice = toNumber(cfg.minPrice, 0);
  cfg.maxPrice = toNumber(cfg.maxPrice, 0);
  cfg.minWinRate = toNumber(cfg.minWinRate, 0);
  cfg.maxApplicantsPerQuota = toNumber(cfg.maxApplicantsPerQuota, 0);
  cfg.maxPerRun = Math.max(1, Math.min(5, Math.round(toNumber(cfg.maxPerRun, 1))));
  cfg.maxDetailChecks = Math.max(1, Math.round(toNumber(cfg.maxDetailChecks, 6)));
  cfg.minIntervalSec = Math.max(0, toNumber(cfg.minIntervalSec, 35));
  cfg.riskCooldownMin = Math.max(10, toNumber(cfg.riskCooldownMin, 120));
  cfg.trackIntervalMin = Math.max(0, Math.round(toNumber(cfg.trackIntervalMin, 120)));
  cfg.memberNotifyMinPrice = Math.max(0, toNumber(cfg.memberNotifyMinPrice, 200));
  cfg.autoApply = toBool(cfg.autoApply, true);
  cfg.acceptPaid = toBool(cfg.acceptPaid, false);
  cfg.acceptFreight = toBool(cfg.acceptFreight, true);
  cfg.acceptPlus = toBool(cfg.acceptPlus, true);
  cfg.acceptFollow = toBool(cfg.acceptFollow, true);
  cfg.acceptMember = toBool(cfg.acceptMember, false);
  cfg.acceptAllRequirements = toBool(cfg.acceptAllRequirements, false);
  cfg.forceDirect = toBool(cfg.forceDirect, true);
  cfg.notifyOnEmpty = toBool(cfg.notifyOnEmpty, false);
  cfg.trackApplying = toBool(cfg.trackApplying, true);
  cfg.notifyHighValueMember = toBool(cfg.notifyHighValueMember, true);
  cfg.cookie = String(cfg.cookie || '').replace(/^cookie:\s*/i, '');
  return cfg;
}

function loadStoredCookie(cfg) {
  var c = null;
  try { c = $.getdata(ckName); } catch (e) { c = null; }
  if (!c) {
    try { c = (cfg ? cfg.cookie : loadConfig().cookie); } catch (e2) { c = ''; }
  }
  return String(c || '').replace(/^cookie:\s*/i, '').trim();
}

function loadStoredUA() {
  var ua = null;
  try { ua = $.getdata(UA_KEY); } catch (e) { ua = null; }
  return String(ua || '').trim() || DEFAULT_UA;
}

function pushNotify(title, subtitle, message) {
  $.title = String(subtitle || title || '');
  var m = String(message || '');
  if (m) { $.log(m); $.notifyMsg.push(m); }
}

// 统一网络请求封装（基于 Env.js $.http，兼容 QX / Surge / Loon / Stash / Node）
function fetchText(url, opts) {
  opts = opts || {};
  var method = String(opts.method || 'GET').toUpperCase();
  var timeout = opts.timeout || 15000;
  var req = {
    url: url,
    headers: opts.headers || {},
    timeout: $.isSurge() ? timeout / 1000 : timeout
  };
  if (opts.body !== undefined && opts.body !== null) req.body = opts.body;
  // Quantumult X 支持在请求级通过 opts.policy 指定网络策略（而非 [task_local] 配置行）
  if ($.isQuanX() && opts.forceDirect) {
    req.opts = Object.assign({}, req.opts || {}, { policy: 'DIRECT' });
  }

  var p = (method === 'POST') ? $.http.post(req) : $.http.get(req);
  var race = Promise.race([
    new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error('当前请求已超时')); }, timeout);
    }),
    p.then(function (resp) {
      var sc = Number(resp && (resp.statusCode || resp.status) || 0);
      var body = (resp && resp.body !== undefined && resp.body !== null) ? String(resp.body) : '';
      if (sc === 401) {
        var e401 = new Error('HTTP 401 登录失效');
        e401.httpStatus = 401;
        e401.body = body;
        throw e401;
      }
      if (sc === 403 || sc === 429) {
        var eRisk = new Error('HTTP ' + sc + ' 触发风控/限流拦截');
        eRisk.httpStatus = sc;
        eRisk.isRisk = true;
        eRisk.body = body;
        throw eRisk;
      }
      if (sc >= 400) {
        var eHttp = new Error('HTTP ' + sc + (body ? (' ' + body.slice(0, 80)) : ''));
        eHttp.httpStatus = sc;
        eHttp.body = body;
        throw eHttp;
      }
      return body;
    })
  ]);
  return race;
}

function apiPost(functionId, body, appid, runtime) {
  var rt = runtime || {};
  var cookie = rt.cookie !== undefined ? rt.cookie : loadStoredCookie();
  var ua = rt.ua || loadStoredUA();
  var url = 'https://api.m.jd.com/client.action?functionId=' + functionId +
    '&appid=' + encodeURIComponent(appid || 'newtry') +
    '&client=wh5&clientVersion=13.6.1';
  return fetchText(url, {
    method: 'POST',
    forceDirect: rt.forceDirect !== false,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
      'Origin': 'https://prodev.m.jd.com',
      'Referer': TRIAL_PAGE_URL,
      'User-Agent': ua,
      'Cookie': cookie
    },
    body: 'body=' + encodeURIComponent(JSON.stringify(body || {}))
  }).then(function (txt) {
    debug(txt, functionId);
    var j;
    try { j = JSON.parse(txt); } catch (e) { throw new Error('响应非 JSON: ' + String(txt).slice(0, 120)); }
    return j;
  });
}

function isApiOk(j) {
  if (!j) return false;
  var code = j.code === undefined || j.code === null ? '' : String(j.code);
  if (code === '0') return true;
  if (j.success === true && (code === '' || code === '0' || code === '1')) return true;
  return false;
}

function isRiskMessage(msg) {
  return /验证|频繁|风控|安全|黑名单|滑块|异常|火爆|繁忙|limit|risk|captcha/i.test(String(msg || ''));
}

function extractReactData(html) {
  var src = String(html || '');
  var m = src.match(/window\.__react_data__\s*=\s*/);
  if (!m) return null;
  var at = m.index;
  var i = src.indexOf('{', at + m[0].length - 1);
  if (i < 0) return null;
  var depth = 0, instr = false, esc = false, quote = '';
  for (var k = i; k < src.length; k++) {
    var c = src.charAt(k);
    if (instr) {
      if (esc) { esc = false; }
      else if (c === '\\') { esc = true; }
      else if (c === quote) { instr = false; }
    } else {
      if (c === '"' || c === "'") { instr = true; quote = c; }
      else if (c === '{') { depth++; }
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(src.slice(i, k + 1)); } catch (e) { $.log('[jd-shiyong] react_data JSON parse fail: ' + e); return null; }
        }
      }
    }
  }
  return null;
}

function findFeedList(data) {
  var found = null;
  function walk(o, d) {
    if (found || o === null || typeof o !== 'object' || d > 80) return;
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) { walk(o[i], d + 1); if (found) return; }
      return;
    }
    if (Array.isArray(o.feedList) && o.feedList.length && o.feedList[0] && (o.feedList[0].skuTitle || o.feedList[0].sku)) {
      found = o.feedList; return;
    }
    var keys = Object.keys(o);
    for (var k = 0; k < keys.length; k++) { walk(o[keys[k]], d + 1); if (found) return; }
  }
  walk(data, 0);
  return found || [];
}

function parseCst(s) {
  if (!s) return 0;
  var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return 0;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5], +m[6]);
}

function dateKey(ts) {
  return new Date(ts + 8 * 3600000).toISOString().slice(0, 10);
}

function classify(title) {
  var low = String(title || '').toLowerCase();
  var names = Object.keys(CATEGORY_RULES);
  for (var i = 0; i < names.length; i++) {
    var cat = names[i];
    var veto = CATEGORY_VETO[cat] || [];
    var blocked = false;
    for (var v = 0; v < veto.length; v++) { if (low.indexOf(String(veto[v]).toLowerCase()) >= 0) { blocked = true; break; } }
    if (blocked) continue;
    var kws = CATEGORY_RULES[cat];
    for (var k = 0; k < kws.length; k++) {
      if (low.indexOf(String(kws[k]).toLowerCase()) >= 0) return cat;
    }
  }
  if (/(\d{2}\s*(?:度|%\s*vol))/i.test(String(title || ''))) {
    var low2 = low;
    var v2 = CATEGORY_VETO['酒'];
    for (var z = 0; z < v2.length; z++) { if (low2.indexOf(String(v2[z]).toLowerCase()) >= 0) return '其他'; }
    return '酒';
  }
  return '其他';
}

function winRate(supply, applicants) {
  var q = toNumber(supply, NaN), a = toNumber(applicants, NaN);
  if (!isFinite(q) || !isFinite(a) || q <= 0 || a < 0) return null;
  return q / (q + a);
}

function scoreOf(c, cfg) {
  var valueScore = Math.min(Math.max(c.price, 0) / 500, 1);
  var compScore = c.rate === null ? 0.5 : Math.min(c.rate / 0.01, 1);
  var kwScore = cfg.keywords.length ? c.keywordHits / cfg.keywords.length : 0.5;
  var total = 0.40 * valueScore + 0.45 * compScore + 0.15 * kwScore;
  if (c.amber) total -= 0.05;
  return Math.round(total * 1000) / 10;
}

function formatRate(rate) {
  if (rate === null || rate === undefined || !isFinite(rate)) return '-';
  return (rate * 100).toFixed(rate < 0.001 ? 3 : 2) + '%';
}

function formatReq(req, isJoinedMember) {
  var name = REQ_NAMES[req] || (req ? ('条件' + req) : '无门槛');
  if (req === 11 && isJoinedMember) return name + '(已入会)';
  return name;
}

function buildMemberJumpUrl(item) {
  if (!item) return '';
  if (item.venderId) {
    return 'https://shop.m.jd.com/member/card?venderId=' + encodeURIComponent(item.venderId) +
      (item.shopId ? ('&shopId=' + encodeURIComponent(item.shopId)) : '');
  }
  return String(item.mSchema || '');
}

function buildCandidates(feedList, cfg, nowMs, rejectedOut, memberSkippedOut) {
  var out = [];
  var reject = function (title, price, reason) {
    if (Array.isArray(rejectedOut)) {
      rejectedOut.push({ title: shortTitle(title || '无标题'), price: price, reason: reason });
    }
  };
  for (var i = 0; i < feedList.length; i++) {
    var raw = feedList[i] || {};
    var title = String(raw.skuTitle || '').trim();
    var price = toNumber(raw.jdPrice, 0);
    if (!title) { reject('无标题', price, '标题为空'); continue; }
    var low = title.toLowerCase();
    var hits = 0;
    if (cfg.keywords.length > 0) {
      var hit = false;
      for (var k = 0; k < cfg.keywords.length; k++) {
        if (low.indexOf(cfg.keywords[k].toLowerCase()) >= 0) { hit = true; hits++; }
      }
      if (!hit) { reject(title, price, '未命中白名单关键词'); continue; }
    }
    var excludedWord = '';
    for (var e = 0; e < cfg.excludes.length; e++) {
      if (cfg.excludes[e] && low.indexOf(cfg.excludes[e].toLowerCase()) >= 0) { excludedWord = cfg.excludes[e]; break; }
    }
    if (excludedWord) { reject(title, price, '命中黑名单[' + excludedWord + ']'); continue; }
    if (Number(raw.activityStatus) !== 1) { reject(title, price, '活动非进行中(status=' + raw.activityStatus + ')'); continue; }
    if (raw.applyState !== null && raw.applyState !== undefined && Number(raw.applyState) !== 0) { reject(title, price, '服务端已申请(applyState=' + raw.applyState + ')'); continue; }
    if (raw.skuHasStock === false || raw.skuHasStock === '0' || raw.skuHasStock === 0) { reject(title, price, '无库存'); continue; }
    var endTs = parseCst(raw.endTime);
    if (endTs && endTs <= nowMs) { reject(title, price, '活动已结束'); continue; }
    var aid = raw.trialActivityId !== null && raw.trialActivityId !== undefined ? String(raw.trialActivityId) : '';
    if (!aid && raw.mSchema) {
      var mm = String(raw.mSchema).match(/[?&]activityId=(\d+)/);
      if (mm) aid = mm[1];
    }
    if (!aid) { reject(title, price, '缺少activityId'); continue; }
    if (cfg.minPrice > 0 && price < cfg.minPrice) { reject(title, price, '价格¥' + price + '<下限¥' + cfg.minPrice); continue; }
    if (cfg.maxPrice > 0 && price > cfg.maxPrice) { reject(title, price, '价格¥' + price + '>上限¥' + cfg.maxPrice); continue; }
    var supply = toNumber(raw.supplyNum, NaN);
    var applicants = toNumber(raw.applyNum, NaN);
    var rate = winRate(supply, applicants);
    if (cfg.minWinRate > 0 && rate !== null && rate < cfg.minWinRate) { reject(title, price, '中签率' + formatRate(rate) + '<下限' + formatRate(cfg.minWinRate)); continue; }
    if (cfg.maxApplicantsPerQuota > 0 && isFinite(supply) && supply > 0 && isFinite(applicants) && (applicants / supply) > cfg.maxApplicantsPerQuota) { reject(title, price, '人/名额比超限'); continue; }
    var tp = toNumber(raw.ysasTrialPrice !== null && raw.ysasTrialPrice !== undefined ? raw.ysasTrialPrice : raw.trialPrice, 0.01);
    if (tp > 0.01 && !cfg.acceptPaid) { reject(title, price, '需付试用价¥' + tp); continue; }
    var cat = classify(title);
    var prIdx = cfg.priority.indexOf(cat);
    if (prIdx < 0) prIdx = cfg.priority.length;
    var req = toNumber(raw.trialRequirement, 0);
    // 识别列表标签中是否已加入该店铺会员（已入会可正常申请，未入会且不接受需会员时直接前置过滤）
    var isJoinedMember = Array.isArray(raw.shopTagVOList) && raw.shopTagVOList.some(function (t) {
      return t && (t.tabKey === 'Joined_member' || /已入会/.test(String(t.labelText || '')));
    });
    if (req === 11 && !isJoinedMember && !cfg.acceptMember && !cfg.acceptAllRequirements) {
      reject(title, price, '需店铺会员(未入会)');
      if (Array.isArray(memberSkippedOut)) {
        memberSkippedOut.push({
          aid: aid, sku: String(raw.sku || ''), title: title, price: price,
          supply: supply, applicants: applicants, rate: rate,
          cat: cat, prIdx: prIdx,
          shopName: String(raw.shopName || ''),
          venderId: raw.venderId !== null && raw.venderId !== undefined ? String(raw.venderId) : '',
          shopId: raw.shopId !== null && raw.shopId !== undefined ? String(raw.shopId) : '',
          mSchema: String(raw.mSchema || '')
        });
      }
      continue;
    }
    var amber = (req === 2 || req === 7);
    var c = {
      aid: aid, sku: String(raw.sku || ''), title: title, price: price,
      supply: supply, applicants: applicants, rate: rate, trialPrice: tp,
      cat: cat, prIdx: prIdx, req: req, isJoinedMember: isJoinedMember,
      amber: amber, keywordHits: hits,
      endTime: String(raw.endTime || ''), shopName: String(raw.shopName || ''),
      score: 0
    };
    c.score = scoreOf(c, cfg);
    out.push(c);
  }
  out.sort(function (a, b) {
    if (a.prIdx !== b.prIdx) return a.prIdx - b.prIdx;
    if (b.score !== a.score) return b.score - a.score;
    var ra = a.rate === null ? -1 : a.rate, rb = b.rate === null ? -1 : b.rate;
    return rb - ra;
  });
  return out;
}

function checkDetail(c, d, cfg) {
  if (!d) return '无详情';
  if (Number(d.activityStatus) !== 1) return '活动非进行中';
  if (d.nowTime && d.activityEndTime && Number(d.activityEndTime) <= Number(d.nowTime)) return '已结束';
  if (d.applyState !== null && d.applyState !== undefined && Number(d.applyState) !== 0) return '已申请过';
  if (d.skuHasStock === false || d.skuHasStock === '0' || d.skuHasStock === 0) return '无库存';
  var op = toNumber(d.orderPrice, 0.01);
  if (op > 0.01 && !cfg.acceptPaid) return '需付' + op + '元';
  var freight = toNumber(d.freight, 0);
  if (freight > 0 && !cfg.acceptFreight) return '需运费' + freight + '元';
  var req = toNumber(d.trialRequirement, c.req);
  if ((req === 6 || req === 9 || req === 12) && !cfg.acceptAllRequirements) return '需' + (REQ_NAMES[req] || ('条件' + req));
  if (req === 11 && !c.isJoinedMember && !cfg.acceptMember && !cfg.acceptAllRequirements) return '需店铺会员';
  if (req === 7 && !cfg.acceptPlus) return 'PLUS专享';
  if (req === 2 && !cfg.acceptFollow) return '需关注店铺';
  if (d.taskInfo && d.taskInfo.eligible === false) {
    return '未满足条件' + (d.taskInfo.taskContent ? '（' + String(d.taskInfo.taskContent).slice(0, 30) + '）' : '');
  }
  return '';
}

function loadState() {
  var st = null;
  try { st = $.getdata(STATE_KEY); } catch (e) { st = null; }
  var s = null;
  if (st) { try { s = JSON.parse(st); } catch (e2) { s = null; } }
  if (!s || typeof s !== 'object') s = {};
  if (!s.appliedIds || typeof s.appliedIds !== 'object') s.appliedIds = {};
  if (!Array.isArray(s.history)) s.history = [];
  if (!s.pendingTrials || typeof s.pendingTrials !== 'object') s.pendingTrials = {};
  if (!s.memberNotifiedIds || typeof s.memberNotifiedIds !== 'object') s.memberNotifiedIds = {};
  s.pendingSyncedAt = toNumber(s.pendingSyncedAt, 0);
  s.pendingInitialized = Boolean(s.pendingInitialized);
  s.appliedToday = toNumber(s.appliedToday, 0);
  s.lastApplyAt = toNumber(s.lastApplyAt, 0);
  s.cooldownUntil = toNumber(s.cooldownUntil, 0);
  s.quotaExhaustedDate = String(s.quotaExhaustedDate || '');
  s.exhaustedNotifiedDate = String(s.exhaustedNotifiedDate || '');
  return s;
}

function formatLeftTime(ms) {
  var n = toNumber(ms, 0);
  if (n <= 0) return '结果即将揭晓';
  var d = Math.floor(n / 86400000);
  var h = Math.floor((n % 86400000) / 3600000);
  var m = Math.floor((n % 3600000) / 60000);
  return (d > 0 ? (d + '天') : '') + h + '小时' + m + '分';
}

function formatApplyDate(v) {
  if (!v) return '';
  var ts = Number(v);
  if (isFinite(ts) && ts > 1000000000) return dateKey(ts);
  return String(v).slice(0, 10);
}

function findMyTrialRecordProvider(reactData) {
  if (!reactData || typeof reactData !== 'object') return null;
  var flrs = reactData.activityData && Array.isArray(reactData.activityData.floorList) ? reactData.activityData.floorList : [];
  for (var i = 0; i < flrs.length; i++) {
    var f = flrs[i];
    if (f && (String(f.styleId) === '00039045' || String(f.moduleId) === '113585137') && f.providerData) {
      return f.providerData;
    }
  }
  for (var j = 0; j < flrs.length; j++) {
    var pd = flrs[j] && flrs[j].providerData;
    if (pd && pd.data && Array.isArray(pd.data.list)) {
      var list = pd.data.list;
      if (!list.length || (list[0] && (list[0].actId !== undefined || list[0].trialName !== undefined))) {
        return pd;
      }
    }
  }
  return null;
}

function isTrackDue(cfg, state, nowMs) {
  if (!cfg.trackApplying) return false;
  if (cfg.trackIntervalMin <= 0) return true;
  if (!state.pendingSyncedAt) return true;
  return (nowMs - state.pendingSyncedAt) >= cfg.trackIntervalMin * 60000;
}

// 同步「申请中」列表（SSR，免 h5st）并检测刚刚结束/开奖的商品
async function syncPendingAndCheckLottery(cfg, state, runtime, newlyApplied) {
  var now = Date.now();
  if (!cfg.trackApplying) return { skipped: true };
  if (!isTrackDue(cfg, state, now)) {
    var leftMin = Math.ceil((cfg.trackIntervalMin * 60000 - (now - state.pendingSyncedAt)) / 60000);
    $.log('⏳ 「申请中」同步未到间隔（约 ' + leftMin + ' 分钟后再查），本次跳过');
    return { skipped: true };
  }

  // 与前序请求拉开 1~2 秒间隔
  await $.wait(randInt(1000, 2000));

  var html;
  try {
    html = await fetchText(MY_TRIAL_RECORD_URL, {
      forceDirect: cfg.forceDirect,
      headers: {
        'User-Agent': runtime.ua,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
        'Cookie': runtime.cookie
      }
    });
  } catch (e) {
    if (e && e.isRisk) {
      state.cooldownUntil = Date.now() + cfg.riskCooldownMin * 60000;
      saveState(state);
      $.log('🛡️ 「我的试用记录」页面触发风控: ' + (e.message || e) + '（已熔断冷却）');
      return { hitRisk: true };
    }
    $.log('⚠️ 「我的试用记录」页面获取失败（不影响原快照）: ' + (e.message || e));
    return { error: true };
  }

  var reactData = extractReactData(html);
  var provider = findMyTrialRecordProvider(reactData);
  if (!provider) {
    $.log('⚠️ 「我的试用记录」未解析到 00039045 楼层数据（不影响原快照）');
    return { error: true };
  }
  if (String(provider.code) === '-600' || /请先登|未登录/.test(String(provider.message || ''))) {
    $.log('⚠️ 「我的试用记录」提示未登录，跳过开奖对比（不影响原快照）');
    return { loginExpired: true };
  }
  var ok = provider.success === true || String(provider.code) === '0';
  var list = provider.data && Array.isArray(provider.data.list) ? provider.data.list : null;
  if (!ok || !list) {
    $.log('⚠️ 「我的试用记录」返回异常 code=' + provider.code + ', msg=' + (provider.message || '无') + '（不影响原快照）');
    return { error: true };
  }

  var nextMap = {};
  var displayLines = [];
  var syncedNewToLedger = 0;
  for (var i = 0; i < list.length; i++) {
    var item = list[i] || {};
    var aid = item.actId !== undefined && item.actId !== null ? String(item.actId) :
      (item.trialActivityId !== undefined && item.trialActivityId !== null ? String(item.trialActivityId) : '');
    if (!aid) continue;
    var title = shortTitle(item.trialName || item.skuTitle || item.wareName || ('活动' + aid));
    var sku = String(item.skuId || item.sku || '');
    var leftTime = toNumber(item.leftTime, 0);
    var applyTime = formatApplyDate(item.applyTime);
    nextMap[aid] = { title: title, sku: sku, applyTime: applyTime, leftTime: leftTime, seenAt: now };
    displayLines.push('  ' + (displayLines.length + 1) + '. ' + title + (applyTime ? (' | 申请:' + applyTime) : '') + ' | ' + formatLeftTime(leftTime));
    if (!state.appliedIds[aid]) {
      state.appliedIds[aid] = { title: title, sku: sku, at: now, price: toNumber(item.jdPrice || item.orderAmount, 0), result: 'applying_sync' };
      syncedNewToLedger++;
    }
  }

  // 将本轮刚刚提交成功、服务端可能略有延迟的新商品也纳入当前基线
  if (Array.isArray(newlyApplied)) {
    for (var n = 0; n < newlyApplied.length; n++) {
      var na = newlyApplied[n];
      if (na && na.aid && !nextMap[na.aid]) {
        nextMap[na.aid] = { title: shortTitle(na.title), sku: na.sku || '', applyTime: dateKey(now), leftTime: 0, seenAt: now };
      }
    }
  }

  $.log('📋 「申请中」同步完成: 当前 ' + Object.keys(nextMap).length + ' 个' + (syncedNewToLedger ? ('（补录台账 ' + syncedNewToLedger + ' 个）') : '') +
    (displayLines.length ? ('\n' + displayLines.join('\n')) : '（暂无等待开奖商品）'));

  var opened = [];
  if (state.pendingInitialized && state.pendingTrials) {
    var prevIds = Object.keys(state.pendingTrials);
    for (var p = 0; p < prevIds.length; p++) {
      var prevAid = prevIds[p];
      if (!nextMap[prevAid]) {
        opened.push({ aid: prevAid, info: state.pendingTrials[prevAid] || {} });
      }
    }
  } else {
    $.log('ℹ️ 首次建立「申请中」基线快照（共 ' + Object.keys(nextMap).length + ' 个），后续开奖变动将自动提醒');
  }

  var notifyLines = [];
  if (opened.length) {
    $.log('🎉 检测到 ' + opened.length + ' 个商品已结束「申请中」（已开奖）:');
    for (var k = 0; k < opened.length; k++) {
      var o = opened[k];
      var oTitle = o.info.title || ('活动' + o.aid);
      var detailHint = '';
      // 最多复核前 5 个已开奖商品的 try_detail，记录状态字段便于后续精准识别中选
      if (k < 5) {
        await $.wait(randInt(1000, 1800));
        try {
          var dj = await apiPost('try_detail', { activityId: safeActivityIdValue(o.aid) }, 'newtry', runtime);
          if (isApiOk(dj) && dj.data) {
            var dd = dj.data;
            $.log('  🔎 [开奖复核] ' + oTitle + ' (' + o.aid + ') -> activityStatus=' + dd.activityStatus +
              ', applyState=' + dd.applyState + ', trialProcess=' + dd.trialProcess +
              (dd.applyStateDesc ? (', desc=' + dd.applyStateDesc) : ''));
            if (dd.applyStateDesc) detailHint = '（' + dd.applyStateDesc + '）';
          } else {
            $.log('  🔎 [开奖复核] ' + oTitle + ' (' + o.aid + ') -> code=' + (dj && dj.code) + ', msg=' + (dj && (dj.message || dj.msg) || '无'));
          }
        } catch (de) {
          $.log('  ⚠️ [开奖复核失败] ' + oTitle + ' -> ' + (de.message || de));
          if (de && de.isRisk) {
            state.cooldownUntil = Date.now() + cfg.riskCooldownMin * 60000;
            break;
          }
        }
      }
      notifyLines.push((k + 1) + '. ' + oTitle + detailHint);
    }
    pushNotify(
      '京东试用',
      '开奖变动提醒（' + opened.length + ' 个）',
      '以下商品已结束等待开奖，请打开京东「我的试用」查看是否中选并及时领取：\n' + notifyLines.join('\n')
    );
  }

  state.pendingTrials = nextMap;
  state.pendingSyncedAt = Date.now();
  state.pendingInitialized = true;
  saveState(state);
  return { synced: true, pendingCount: Object.keys(nextMap).length, openedCount: opened.length };
}

function saveState(s) {
  try {
    var ids = Object.keys(s.appliedIds || {});
    if (ids.length > 500) {
      ids.sort(function (a, b) { return (s.appliedIds[a].at || 0) - (s.appliedIds[b].at || 0); });
      for (var i = 0; i < ids.length - 500; i++) delete s.appliedIds[ids[i]];
    }
    var mIds = Object.keys(s.memberNotifiedIds || {});
    if (mIds.length > 200) {
      mIds.sort(function (a, b) { return (s.memberNotifiedIds[a].at || 0) - (s.memberNotifiedIds[b].at || 0); });
      for (var j = 0; j < mIds.length - 200; j++) delete s.memberNotifiedIds[mIds[j]];
    }
    if (s.history && s.history.length > 100) s.history = s.history.slice(-100);
    $.setdata(JSON.stringify(s), STATE_KEY);
  } catch (e) { $.log('[jd-shiyong] state save error: ' + e); }
}

// 检测并推送高价值未入会商品提醒（去重，每个商品仅提醒一次，点击通知可直达开卡页）
function notifyHighValueMemberItems(memberSkipped, cfg, state) {
  if (!cfg.notifyHighValueMember || !Array.isArray(memberSkipped) || !memberSkipped.length) return [];
  var hits = [];
  for (var i = 0; i < memberSkipped.length; i++) {
    var m = memberSkipped[i];
    if (!m || !m.aid) continue;
    if (state.appliedIds[m.aid]) continue;
    if (m.price < cfg.memberNotifyMinPrice) continue;
    if (state.memberNotifiedIds[m.aid]) {
      $.log('ℹ️ [高价值未入会已提醒过] ' + shortTitle(m.title) + ' (¥' + m.price + ')');
      continue;
    }
    hits.push(m);
  }
  if (!hits.length) return [];
  hits.sort(function (a, b) {
    if (a.prIdx !== b.prIdx) return a.prIdx - b.prIdx;
    return b.price - a.price;
  });
  var now = Date.now();
  var firstUrl = buildMemberJumpUrl(hits[0]);
  if (firstUrl && !$.openUrl) $.openUrl = firstUrl;
  var msgLines = [];
  for (var k = 0; k < hits.length; k++) {
    var item = hits[k];
    var url = buildMemberJumpUrl(item);
    state.memberNotifiedIds[item.aid] = { title: shortTitle(item.title), price: item.price, at: now };
    msgLines.push((k + 1) + '. [' + item.cat + '] ' + shortTitle(item.title) + ' ¥' + item.price +
      (item.shopName ? ('（' + item.shopName + '）') : '') + (url ? ('\n   开卡直达: ' + url) : ''));
  }
  saveState(state);
  pushNotify(
    '京东试用',
    '发现 ' + hits.length + ' 个高价值需入会商品（≥¥' + cfg.memberNotifyMinPrice + '）',
    '点击通知可直达开卡，手动入会后下轮将自动申请：\n' + msgLines.join('\n')
  );
  return hits;
}

function shortTitle(t) {
  var s = String(t || '');
  return s.length > 28 ? s.slice(0, 28) + '…' : s;
}

function safeActivityIdValue(aid) {
  var n = Number(aid);
  return (isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER && String(n) === String(aid)) ? n : String(aid);
}

async function run() {
  var cfg = loadConfig();
  var state = loadState();
  var now = Date.now();
  var today = dateKey(now);
  if (state.date !== today) {
    state.date = today;
    state.appliedToday = 0;
    state.quotaExhaustedDate = '';
    state.exhaustedNotifiedDate = '';
  }

  // ===== 前置 0 请求智能跳过（参照 LH.js，避免达上限或风控期重复打点）=====
  if (cfg.autoApply && state.cooldownUntil && now < state.cooldownUntil) {
    var leftMin = Math.ceil((state.cooldownUntil - now) / 60000);
    $.log('🛡️ 处于风控冷却熔断期，剩余约 ' + leftMin + ' 分钟，0 请求自动跳过');
    saveState(state);
    return;
  }
  if (cfg.autoApply && (state.appliedToday >= 5 || state.quotaExhaustedDate === today)) {
    if (isTrackDue(cfg, state, now)) {
      var ckOnlyTrack = loadStoredCookie(cfg);
      if (ckOnlyTrack) {
        $.log('✅ 今日(' + today + ')申请额度已满(' + state.appliedToday + '/5)，跳过申请，仅检查「申请中」开奖变动...');
        await $.wait(randInt(2, 6) * 1000);
        await syncPendingAndCheckLottery(cfg, state, { cookie: ckOnlyTrack, ua: loadStoredUA(), forceDirect: cfg.forceDirect }, []);
        return;
      }
    }
    $.log('✅ 今日(' + today + ')试用额度已用完或达本地上限(' + state.appliedToday + '/5)，前置 0 请求自动跳过');
    saveState(state);
    return;
  }
  if (cfg.autoApply && cfg.minIntervalSec > 0 && state.lastApplyAt && (now - state.lastApplyAt) < cfg.minIntervalSec * 1000) {
    var leftSec = Math.ceil((cfg.minIntervalSec * 1000 - (now - state.lastApplyAt)) / 1000);
    $.log('⏳ 距上次申请不足 ' + cfg.minIntervalSec + ' 秒（还差 ' + leftSec + ' 秒），0 请求自动跳过');
    saveState(state);
    return;
  }

  var cookie = loadStoredCookie(cfg);
  if (!cookie) {
    pushNotify('京东试用', '没有 Cookie', '请把本文件配置为 rewrite script-request-header 并在京东 App 打开试用页刷新，或手动写入 $prefs jd_shiyong_cookie。');
    saveState(state);
    return;
  }

  var ua = loadStoredUA();
  var runtime = { cookie: cookie, ua: ua, forceDirect: cfg.forceDirect };

  // 启动随机抖动 3~10 秒（打破 Cron 精确整秒触发规律，同时兼顾圈X执行时限）
  var startJitter = randInt(3, 10);
  $.log('🎲 防周期风控随机延迟启动 ' + startJitter + ' 秒...');
  await $.wait(startJitter * 1000);

  var html;
  try {
    html = await fetchText(TRIAL_PAGE_URL, {
      forceDirect: cfg.forceDirect,
      headers: {
        'User-Agent': ua,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
        'Cookie': cookie
      }
    });
  } catch (e) {
    if (e && e.isRisk) {
      state.cooldownUntil = Date.now() + cfg.riskCooldownMin * 60000;
      pushNotify('京东试用', '页面风控拦截', String(e.message || e) + '，已熔断冷却 ' + cfg.riskCooldownMin + ' 分钟');
    } else {
      pushNotify('京东试用', '页面获取失败', String(e.message || e));
    }
    saveState(state);
    return;
  }
  var data = extractReactData(html);
  if (!data) {
    var hint = (/登录|plogin/.test(html) ? '疑似登录态失效，请刷新 Cookie。' : '页面结构可能变化。');
    pushNotify('京东试用', '页面解析失败', '未找到 window.__react_data__。' + hint);
    saveState(state);
    return;
  }
  var feed = findFeedList(data);
  if (!feed.length) {
    pushNotify('京东试用', '列表为空', 'react_data 中未找到 feedList；可能活动改版。');
    saveState(state);
    return;
  }

  var rejected = [];
  var memberSkipped = [];
  var allCands = buildCandidates(feed, cfg, Date.now(), rejected, memberSkipped);
  var cands = allCands.filter(function (c) { return !state.appliedIds[c.aid]; });
  var ledgerSkippedList = allCands.filter(function (c) { return !!state.appliedIds[c.aid]; });
  var ledgerSkipped = ledgerSkippedList.length;

  // 输出完整初筛结果日志（筛选模式、原始数量、通过候选及打分、台账跳过与初筛淘汰明细）
  var filterModeText = cfg.keywords.length > 0 ? ('白名单(' + cfg.keywords.length + '词)+黑名单(' + cfg.excludes.length + '词)') : ('黑名单(' + cfg.excludes.length + '词)');
  $.log('📦 列表初筛 [' + filterModeText + ']: 原始 ' + feed.length + ' 条｜初筛通过 ' + allCands.length + ' 条｜待申请 ' + cands.length + ' 条｜台账跳过 ' + ledgerSkipped + ' 条｜初筛淘汰 ' + rejected.length + ' 条');
  if (allCands.length) {
    $.log('🎯 初筛通过候选 (' + allCands.length + ' 条，按优先级排序):\n' + allCands.map(function (c, idx) {
      var ledgerRec = state.appliedIds[c.aid];
      var statusText = ledgerRec ? ('台账已跳过:' + (ledgerRec.result || 'applied')) : '待评估';
      var quotaText = (isFinite(c.supply) ? c.supply : '?') + '份/' + (isFinite(c.applicants) ? c.applicants : '?') + '人(' + formatRate(c.rate) + ')';
      return '  ' + (idx + 1) + '. [' + c.cat + '] ' + shortTitle(c.title) + ' | ¥' + c.price + ' | ' + quotaText + ' | 分:' + c.score + ' | ' + formatReq(c.req, c.isJoinedMember) + ' | ' + statusText;
    }).join('\n'));
  }
  if (rejected.length) {
    $.log('🚫 初筛淘汰明细 (' + rejected.length + ' 条):\n' + rejected.map(function (r) {
      return '  - ' + r.title + ' (¥' + r.price + ') -> ' + r.reason;
    }).join('\n'));
  }

  // 检查并推送高价值未入会商品（每个活动仅提醒一次）
  notifyHighValueMemberItems(memberSkipped, cfg, state);

  // 页面加载与额度接口之间短暂随机停顿
  await $.wait(randInt(1000, 2000));

  var remaining = null;
  try {
    var q = await apiPost('try_rafflecount', {}, 'newtry', runtime);
    if (isApiOk(q) && q.data) remaining = toNumber(q.data.remainingNum, null);
    else if (q && String(q.code) === '-600') {
      pushNotify('京东试用', '登录失效', String(q.message || '请先登录'));
      saveState(state);
      return;
    }
  } catch (e) {
    if (e && e.isRisk) {
      state.cooldownUntil = Date.now() + cfg.riskCooldownMin * 60000;
      pushNotify('京东试用', '额度查询风控', String(e.message || e) + '，已熔断冷却 ' + cfg.riskCooldownMin + ' 分钟');
      saveState(state);
      return;
    }
    $.log('[jd-shiyong] quota api error: ' + e);
  }

  if (cfg.autoApply && remaining !== null && remaining <= 0) {
    state.quotaExhaustedDate = today;
    if (state.exhaustedNotifiedDate !== today) {
      state.exhaustedNotifiedDate = today;
      pushNotify('京东试用', '今日额度已用完', 'remainingNum=0；本地已申请 ' + state.appliedToday + ' 次，今日后续任务将自动跳过。');
    } else {
      $.log('ℹ️ 今日额度已用完（remainingNum=0），静默跳过');
    }
    saveState(state);
    await syncPendingAndCheckLottery(cfg, state, runtime, []);
    return;
  }

  if (!cands.length) {
    var emptyMsg = '列表 ' + feed.length + ' 条，筛选后 0 条' + (ledgerSkipped ? '（台账跳过 ' + ledgerSkipped + '）' : '') +
      '；剩余额度 ' + (remaining === null ? '未知' : remaining) + '。';
    if (!cfg.autoApply || cfg.notifyOnEmpty) {
      pushNotify('京东试用', cfg.autoApply ? '无符合条件' : '只读巡检完成', emptyMsg);
    } else {
      $.log('ℹ️ 本轮无符合条件商品（静默）：' + emptyMsg);
    }
    saveState(state);
    await syncPendingAndCheckLottery(cfg, state, runtime, []);
    return;
  }

  var matched = [];
  var applied = [];
  var skipped = [];
  var stopped = '';
  var hitRisk = false;
  var detailChecks = 0;
  var appliedThisRun = 0;
  var i = 0;

  while (i < cands.length && detailChecks < cfg.maxDetailChecks) {
    if (cfg.autoApply && appliedThisRun >= cfg.maxPerRun) break;
    if (cfg.autoApply && remaining !== null && remaining <= 0) {
      state.quotaExhaustedDate = today;
      stopped = '今日额度已用完';
      break;
    }
    if (cfg.autoApply && state.appliedToday >= 5) { stopped = '本地每日上限'; break; }
    if (cfg.autoApply && cfg.minIntervalSec > 0 && state.lastApplyAt && (Date.now() - state.lastApplyAt) < cfg.minIntervalSec * 1000) {
      stopped = '距上次申请不足 ' + cfg.minIntervalSec + ' 秒，等待下次定时任务';
      break;
    }

    // 多次详情请求之间加入 1~2.5 秒随机防频控延迟
    if (detailChecks > 0) {
      await $.wait(randInt(1000, 2500));
    }

    var c = cands[i++];
    detailChecks++;
    var dj;
    try {
      dj = await apiPost('try_detail', { activityId: String(c.aid) }, 'newtry', runtime);
    } catch (e) {
      if (e && e.isRisk) {
        hitRisk = true;
        stopped = '详情接口触发风控: ' + (e.message || e);
        $.log('🛡️ [详情风控] ' + shortTitle(c.title) + ' -> ' + stopped);
        break;
      }
      $.log('⏭️ [详情请求失败] ' + shortTitle(c.title) + ' -> ' + (e.message || e));
      skipped.push(shortTitle(c.title) + '：详情请求失败');
      continue;
    }
    if (!isApiOk(dj) && !(dj && dj.data)) {
      if (dj && String(dj.code) === '-600') { stopped = '登录态失效，请刷新 Cookie'; break; }
      var dMsg = String(dj && (dj.message || dj.msg) || '详情失败');
      if (isRiskMessage(dMsg)) {
        hitRisk = true;
        stopped = '详情接口风控拦截: ' + dMsg;
        $.log('🛡️ [详情风控] ' + shortTitle(c.title) + ' -> ' + dMsg);
        break;
      }
      $.log('⏭️ [详情异常] ' + shortTitle(c.title) + ' -> code=' + (dj && dj.code) + ', msg=' + dMsg);
      skipped.push(shortTitle(c.title) + '：' + dMsg.slice(0, 30));
      continue;
    }
    var d = dj && dj.data ? dj.data : null;
    var reason = checkDetail(c, d, cfg);
    if (reason) {
      $.log('⏭️ [详情未通过] ' + shortTitle(c.title) + ' (¥' + c.price + ') -> ' + reason);
      skipped.push(shortTitle(c.title) + '：' + reason);
      continue;
    }
    $.log('🔍 [详情通过] ' + shortTitle(c.title) + ' (¥' + c.price + ', 运费¥' + toNumber(d && d.freight, 0) + ', ' + formatReq(toNumber(d && d.trialRequirement, c.req), c.isJoinedMember) + ')');

    if (!cfg.autoApply) {
      matched.push(c);
      if (matched.length >= 5) break;
      continue;
    }

    // 查看详情后模拟真人停顿 1~2 秒再点击申请
    await $.wait(randInt(1000, 2000));

    var aj;
    try {
      aj = await apiPost('try_apply', { activityId: safeActivityIdValue(c.aid) }, 'newtry', runtime);
    } catch (e) {
      if (e && e.isRisk) hitRisk = true;
      stopped = '申请请求失败: ' + (e.message || e);
      break;
    }
    var msg = String(aj && (aj.message || aj.msg) || '');
    var text = JSON.stringify(aj || {});
    var ok = isApiOk(aj) || /申请成功/.test(text);
    if (ok) {
      var at = Date.now();
      state.appliedIds[c.aid] = { title: shortTitle(c.title), sku: c.sku, at: at, price: c.price };
      state.appliedToday = (state.appliedToday || 0) + 1;
      state.lastApplyAt = at;
      state.history.push({ at: at, aid: c.aid, sku: c.sku, title: shortTitle(c.title), price: c.price, result: 'applied' });
      applied.push(c);
      appliedThisRun++;
      if (remaining !== null) {
        remaining = Math.max(0, remaining - 1);
        if (remaining <= 0) state.quotaExhaustedDate = today;
      }
      saveState(state);
      $.log('✅ [jd-shiyong] 申请成功: ' + c.title + ' (' + c.aid + ')');
    } else if (/已申请|已参与|重复申请/.test(msg)) {
      state.appliedIds[c.aid] = { title: shortTitle(c.title), sku: c.sku, at: Date.now(), price: c.price, result: 'already' };
      $.log('⏭️ [已申请过] ' + shortTitle(c.title) + ' -> ' + msg);
      skipped.push(shortTitle(c.title) + '：已申请过');
      saveState(state);
    } else if ((aj && String(aj.code) === '-120') || /不是会员|只限会员|注册会员/.test(msg)) {
      state.appliedIds[c.aid] = { title: shortTitle(c.title), sku: c.sku, at: Date.now(), price: c.price, result: 'need_member' };
      $.log('⏭️ [需店铺会员] ' + shortTitle(c.title) + ' -> code=' + (aj && aj.code) + ', ' + msg);
      skipped.push(shortTitle(c.title) + '：需店铺会员（已记入跳过台账）');
      saveState(state);
    } else {
      $.log('❌ [申请未成功] ' + shortTitle(c.title) + ' -> code=' + (aj && aj.code) + ', msg=' + (msg || '无') + ' | 响应: ' + text.slice(0, 200));
      if (/次数|额度|上限/.test(msg)) {
        state.quotaExhaustedDate = today;
        stopped = '今日额度已用完: ' + msg;
        saveState(state);
        break;
      }
      if (/登录/.test(msg) || (aj && String(aj.code) === '-600')) {
        stopped = '登录态失效: ' + msg;
        saveState(state);
        break;
      }
      if (isRiskMessage(msg) || /失败/.test(msg)) {
        if (isRiskMessage(msg)) hitRisk = true;
        stopped = '申请失败: ' + msg;
        state.history.push({ at: Date.now(), aid: c.aid, sku: c.sku, title: shortTitle(c.title), result: 'failed', message: msg });
        saveState(state);
        break;
      }
      skipped.push(shortTitle(c.title) + '：' + (msg || '申请失败'));
    }
  }

  // 输出本轮因达到上限或提前停止而尚未评估的剩余候选
  if (i < cands.length) {
    var pendingRest = cands.slice(i);
    $.log('🕒 本轮暂未处理候选 (' + pendingRest.length + ' 条，留待下次定时):\n' + pendingRest.map(function (c, idx) {
      return '  ' + (idx + 1) + '. [' + c.cat + '] ' + shortTitle(c.title) + ' (¥' + c.price + ', ' + formatReq(c.req, c.isJoinedMember) + ')';
    }).join('\n'));
  }

  if (hitRisk) {
    state.cooldownUntil = Date.now() + cfg.riskCooldownMin * 60000;
    stopped += '（已风控熔断冷却 ' + cfg.riskCooldownMin + ' 分钟）';
  }
  saveState(state);

  var mode = cfg.autoApply ? '自动申请' : '只读巡检';
  var lines = [mode + '｜筛选 ' + allCands.length + ' 条｜额度 ' + (remaining === null ? '未知' : remaining)];
  if (cfg.autoApply) {
    if (applied.length) {
      lines.push('本轮申请成功 ' + applied.length + ' 笔：');
      for (var a = 0; a < applied.length && a < 3; a++) lines.push((a + 1) + '. ' + shortTitle(applied[a].title) + ' ¥' + applied[a].price);
    } else {
      lines.push('本轮未申请。');
    }
  } else {
    if (matched.length) {
      lines.push('符合条件 ' + matched.length + ' 个：');
      for (var m = 0; m < matched.length && m < 5; m++) lines.push((m + 1) + '. ' + shortTitle(matched[m].title) + ' ¥' + matched[m].price + ' 中签率' + (matched[m].rate === null ? '-' : Math.round(matched[m].rate * 1000) / 10 + '%'));
    } else {
      lines.push('没有符合全部条件的商品。');
    }
  }
  if (skipped.length) {
    lines.push('跳过 ' + skipped.length + ' 个（' + skipped[0] + (skipped.length > 1 ? ' 等' : '') + '）');
    $.log('📋 跳过明细 (' + skipped.length + ' 项):\n' + skipped.map(function (item, idx) {
      return '  ' + (idx + 1) + '. ' + item;
    }).join('\n'));
  }
  if (stopped) lines.push('停止原因：' + stopped);

  // 仅在有实质结果（申请成功、只读巡检、风控/登录异常或开启空通知）时推送，避免频繁打扰
  var shouldNotify = !cfg.autoApply || applied.length > 0 || hitRisk || /登录|失败/.test(stopped) || cfg.notifyOnEmpty;
  if (shouldNotify) {
    pushNotify('京东试用', cfg.autoApply ? (applied.length ? '申请成功 ' + applied.length + ' 笔' : (hitRisk ? '触发风控冷却' : '任务停止')) : '只读巡检', lines.join('\n'));
  } else {
    $.log('ℹ️ 本轮执行摘要（静默）：\n' + lines.join('\n'));
  }

  // 本轮未触发风控且未登录失效时，按间隔同步「申请中」并检测开奖变动
  if (!hitRisk && !/登录/.test(stopped)) {
    await syncPendingAndCheckLottery(cfg, state, runtime, applied);
  }
}

// 抓取 Cookie 与真实 UA（rewrite: script-request-header；与定时任务共用同一文件）
function getCookie() {
  try {
    if (typeof $request === 'undefined' || !$request) return;
    if ($request.method === 'OPTIONS') return;
    var header = ObjectKeys2LowerCase($request.headers || {});
    var cookie = header.cookie || '';
    if (!cookie) { $.log('[jd-shiyong] 请求头无 Cookie'); return; }
    var url = String($request.url || '');
    if (!/jd\.com/i.test(url)) { $.log('[jd-shiyong] 非 jd.com 请求，忽略'); return; }

    var store = {};
    var old = '';
    try { old = $.getdata(ckName) || ''; } catch (e) { old = ''; }
    var sources = [old, cookie];
    for (var s = 0; s < sources.length; s++) {
      String(sources[s] || '').split(';').forEach(function (p) {
        var idx = p.indexOf('=');
        if (idx > 0) {
          var k = p.slice(0, idx).trim();
          var v = p.slice(idx + 1).trim();
          // 拒绝空值覆盖已有有效凭证
          if (k && v !== '') {
            store[k] = v;
          }
        }
      });
    }

    // 同步保存真实客户端 UA（避免使用过旧的固定 UA）
    var reqUA = header['user-agent'] || '';
    if (reqUA && /jdapp|Mobile/i.test(reqUA)) {
      var oldUA = '';
      try { oldUA = $.getdata(UA_KEY) || ''; } catch (e) { oldUA = ''; }
      if (reqUA !== oldUA) {
        $.setdata(reqUA, UA_KEY);
      }
    }

    // 只在拿到有效登录态时保存，避免把匿名 Cookie 覆盖进去
    if (store.thor || store.pt_key || store.pin) {
      // 优先收敛保留核心登录/风控字段；若总字段不多则全保留，避免 Cookie 无限膨胀
      var allKeys = Object.keys(store);
      var keepKeys = allKeys.length > 25
        ? allKeys.filter(function (k) { return CORE_COOKIE_KEYS.has(k); })
        : allKeys;
      var parts = [];
      for (var j = 0; j < keepKeys.length; j++) parts.push(keepKeys[j] + '=' + store[keepKeys[j]]);
      var nextCookie = parts.join('; ');

      // 仅在关键登录字段发生变化时写入并提示，避免反复重写刷盘与弹窗刷屏
      var oldMap = {};
      String(old || '').split(';').forEach(function (p) {
        var idx = p.indexOf('=');
        if (idx > 0) oldMap[p.slice(0, idx).trim()] = p.slice(idx + 1).trim();
      });
      var authChanged = (oldMap.pt_key !== store.pt_key) || (oldMap.thor !== store.thor) || (oldMap.pin !== store.pin) || !old;

      if (nextCookie !== old) {
        $.setdata(nextCookie, ckName);
        $.log('[jd-shiyong] Cookie 已更新');
      }
      if (authChanged) {
        $.msg($.name, '🎉获取Cookie成功!', '已同步保存最新登录态与设备 UA');
      }
    } else {
      $.log('[jd-shiyong] Cookie 中无登录态，未保存');
    }
  } catch (e) {
    $.log('[jd-shiyong] getCookie error: ' + e);
  }
}

async function main() {
  $.notifyMsg = [];
  $.title = "";
  $.avatar = "";
  $.openUrl = "";
  $.ckStatus = true;
  try {
    await run();
  } finally {
    try { await sendMsg($.notifyMsg.join("\n")); } catch (e) { $.log('[jd-shiyong] sendMsg error: ' + e); }
  }
}

// 主程序执行入口（参照 LH.js：rewrite 走抓 Cookie 并原样放行，定时任务走 main）
const isRewrite = typeof $request !== "undefined";
!(async () => {
  try {
    if (isRewrite) {
      await getCookie();
    } else {
      await main();
    }
  } catch (e) {
    throw e;
  }
})()
  .catch((e) => { $.logErr(e); $.msg($.name, `⛔️ script run error!`, e.message || e); })
  .finally(async () => {
    // 圈X Rewrite 必须返回空对象 {} 放行原请求，定时任务直接 $.done()
    $.done(isRewrite ? {} : undefined);
  });

async function sendMsg(a) {
  if (!a) return;
  if ($.isNode()) {
    notify ? await notify.sendNotify($.name, a) : $.log(a);
  } else {
    var attach = {};
    if ($.avatar) attach["media-url"] = $.avatar;
    if ($.openUrl) attach["open-url"] = $.openUrl;
    $.msg($.name, $.title || "", a, attach);
  }
}
function debug(g, e = "debug") { "true" === $.is_debug && ($.log(`\n-----------${e}------------\n`), $.log("string" == typeof g ? g : $.toStr(g) || `debug error => t=${g}`), $.log(`\n-----------${e}------------\n`)) }
//From xream's ObjectKeys2LowerCase
function ObjectKeys2LowerCase(obj) { return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])) };
//From chavyleung's Env.js
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
