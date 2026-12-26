/**************************************
脚本名称：龙湖签到 感谢leiyiyan、Sliverkiss提供的脚本帮助
脚本作者：@cqmoyf
更新日期：2026-11-27 (风控与参数全面优化版)

⚠️免责声明
------------------------------------------
1、此脚本仅用于学习研究，不保证其合法性、准确性、有效性，请根据情况自行判断，本人对此不承担任何保证责任。
2、由于此脚本仅用于学习研究，您必须在下载后 24 小时内将所有内容从您的计算机或手机或任何存储设备中完全删除，若违反规定引起任何事件本人对此均不负责。
3、请勿将此脚本用于任何商业或非法目的，若违反规定请自行对此负责。
4、此脚本涉及应用与本人无关，本人对因此引起的任何隐私泄漏或其他后果不承担任何责任。
5、本人对任何脚本引发的问题概不负责，包括但不限于由脚本错误引起的任何损失和损害。
6、如果任何单位或个人认为此脚本可能涉嫌侵犯其权利，应及时通知并提供身份证明，所有权证明，我们将在收到认证文件确认后删除此脚本。
7、所有直接或间接使用、查看此脚本的人均应该仔细阅读此声明。本人保留随时更改或补充此声明的权利。一旦您使用或复制了此脚本，即视为您已接受此免责声明。

Quantumult X 参考配置：
[task_local]
# 周一、三、五：10:19 首次运行，15:43 兜底补跑
19 10 * * 1,3,5 https://raw.githubusercontent.com/cqmoyf/script/main/LH.js, tag=龙湖天街, enabled=true
43 15 * * 1,3,5 https://raw.githubusercontent.com/cqmoyf/script/main/LH.js, tag=龙湖天街-补签, enabled=true

# 周二、四、六、日：08:37 首次运行，16:28 兜底补跑
37 8 * * 2,4,6,0 https://raw.githubusercontent.com/cqmoyf/script/main/LH.js, tag=龙湖天街, enabled=true
28 16 * * 2,4,6,0 https://raw.githubusercontent.com/cqmoyf/script/main/LH.js, tag=龙湖天街-补签, enabled=true

[filter_local]
HOST-SUFFIX, longfor.com, DIRECT
******************************************/

const $ = new Env("龙湖天街");
const ckName = "lhtj_data";
// 定义需要签到的活动配置（按小程序端 / App 端严格区分渠道、Bu-Code 与风控源）
const activityConfigs = [
    {
        activity_no: '11111111111686241863606037740000', // 龙湖天街小程序每日签到
        name: '小程序签到',
        platform: 'mp',
        channel: 'C2',
        buCode: 'C20400',
        dxRiskSource: '5'
    },
    {
        activity_no: '11111111111736501868255956070000', // 龙湖 App 每日签到
        name: 'App签到',
        platform: 'app',
        channel: 'L0',
        buCode: 'L00602',
        dxRiskSource: '2'
    }
];
const activityNos = activityConfigs.map(c => c.activity_no);
// 每日签到网关 (lmarketing-task-api) 固定专属 Gaia Key，防止被其他模块抓包 Key 污染
const SIGNIN_GAIA_KEY = 'c06753f1-3e68-437d-b592-b94656ea5517';
let lotteryConfigs = [
    { activity_no: 'AP26W103O075UXPC', component_no: 'CD14E44948S9WIO8' }
];

// 龙湖 App 专属 User-Agent（App 签到、抽奖签到与抽奖使用，严格匹配 supera 客户端指纹）
const DEFAULT_APP_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 &MAIAWebKit_iOS_com.longfor.supera_1.31.1_202611201055_Default_3.3.1.0';

// 微信小程序 User-Agent（天街小程序每日签到使用）
const DEFAULT_MP_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.81(0x18005131) NetType/WIFI Language/zh_CN miniProgram/wx50282644351869da';
const DEFAULT_UA = DEFAULT_MP_UA;

// 获取 userCookie
const userCookie = $.toObj($.isNode() ? process.env[ckName] : $.getdata(ckName)) || [];
// 消息通知
const notify = $.isNode() ? (() => { try { return require('./sendNotify'); } catch (e) { return null; } })() : null;
$.notifyMsg = [];
// 调试日志（兼容 BoxJS lhtj_is_debug 布尔/字符串及旧 is_debug）
const _rawDebug = $.isNode()
    ? (process.env.IS_DEBUG || process.env.IS_DEDUG)
    : (($.getdata('lhtj_is_debug') !== null && $.getdata('lhtj_is_debug') !== undefined && $.getdata('lhtj_is_debug') !== '') ? $.getdata('lhtj_is_debug') : $.getdata('is_debug'));
$.is_debug = String(_rawDebug || 'false').trim().toLowerCase() === 'true' ? 'true' : 'false';
$.doFlag = { "true": "✅", "false": "⛔️" };

const baseUrl = "";
const _headers = {};
const dailyStateKey = "lhtj_daily_state";

// 获取本地当日日期 YYYY-MM-DD
function getTodayDate() {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

// 读取今日任务完成状态（跨日自动重置）
function loadDailyState() {
    const today = getTodayDate();
    const saved = $.getjson(dailyStateKey, null);
    if (saved && saved.date === today && saved.accounts && typeof saved.accounts === 'object') {
        return saved;
    }
    return { date: today, accounts: {} };
}

// 持久化今日任务完成状态
function saveDailyState(state) {
    try {
        $.setjson(state, dailyStateKey);
    } catch (e) {
        $.log(`⚠️ 保存今日状态失败: ${e.message || e}`);
    }
}

// 获取账号稳定标识
function getAccountId(user, index) {
    return user.token || user.authtoken || user['x-lf-usertoken'] || user.userName || `account_${index}`;
}

// 获取或初始化单个账号的今日状态
function getAccountState(dailyState, accountId) {
    if (!dailyState.accounts[accountId]) {
        dailyState.accounts[accountId] = {
            signedActivities: [],
            lotterySigned: false,
            lotteryClicked: false
        };
    }
    const acc = dailyState.accounts[accountId];
    if (!Array.isArray(acc.signedActivities)) acc.signedActivities = [];
    return acc;
}

// Fisher-Yates 随机打乱数组（打破固定活动顺序）
function shuffleArray(arr) {
    const list = [...arr];
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

// 检查响应中的风控或异常状态
function checkRiskOrError(res, actionName = "") {
    if (!res) {
        return { isError: true, isRisk: false, isRetryable: true, msg: `${actionName}接口无响应或网络异常` };
    }
    const httpStatus = res.http_status_code;
    if (httpStatus) {
        if (httpStatus === 401) {
            return { isError: true, isRisk: false, isRetryable: false, msg: `用户登录凭证已失效(HTTP 401)，请重新抓包` };
        }
        if (httpStatus === 403) {
            return { isError: true, isRisk: true, isRetryable: false, msg: `触发网关/WAF风控拦截(HTTP 403)，可能 DXRisk-Token 过期或设备指纹异常` };
        }
        if (httpStatus === 429) {
            return { isError: true, isRisk: true, isRetryable: true, msg: `请求过于频繁被限流(HTTP 429)，请增大执行间隔` };
        }
        if (httpStatus >= 500) {
            return { isError: true, isRisk: false, isRetryable: true, msg: `服务端异常(HTTP ${httpStatus})` };
        }
    }
    const resMsg = String(res.message || res.msg || "");
    const isRiskMsg = /风控|验证码|安全校验|滑块|频繁|设备异常|黑名单|risk|captcha/i.test(resMsg);
    const isRiskData = res?.data?.risk_code || res?.data?.captcha_required || res?.data?.need_captcha;
    if (isRiskMsg || isRiskData) {
        return { isError: true, isRisk: true, isRetryable: /频繁/i.test(resMsg), msg: `触发风控拦截: ${resMsg || '需完成滑块验证码或设备指纹失效'}` };
    }
    const isSoftLimit = /火爆|繁忙|稍后再试|稍后重试|人数过多|限流|开小差|超时|busy|limit/i.test(resMsg);
    if (isSoftLimit) {
        return { isError: true, isRisk: true, isRetryable: true, msg: `触发软风控/柔性限流: ${resMsg}` };
    }
    return { isError: false, isRisk: false, isRetryable: false, msg: "" };
}

const fetch = async (o) => {
    try {
        if (typeof o === 'string') o = { url: o };
        if (o?.url?.startsWith("/") || o?.url?.startsWith(":")) o.url = baseUrl + o.url;
        const res = await Request({ ...o, headers: o.headers || _headers, url: o.url });
        debug(res, o?.url?.replace(/\/+$/, '').substring(o?.url?.lastIndexOf('/') + 1));
        if (res?.message && /登录已过期|用户未登录/.test(res.message)) {
            throw new Error(`用户登录凭证已过期`);
        }
        return res;
    } catch (e) {
        $.ckStatus = false;
        $.log(`⛔️ 请求发起失败！${e.message || e}`);
        return null;
    }
};

async function main() {
    try {
        if (!userCookie || !userCookie.length) throw new Error("找不到可用的帐户，请配置环境变量或通过抓包获取数据");
        $.log(`⚙️ 发现 ${userCookie.length} 个帐户\n`);

        const dailyState = loadDailyState();
        const today = dailyState.date;

        // 快速预检：若全部账号今日均已完成，直接跳过以实现 0 请求零打扰
        const hasPendingAccount = userCookie.some((u, idx) => {
            const accState = getAccountState(dailyState, getAccountId(u, idx));
            const pendingActs = activityNos.filter(no => !accState.signedActivities.includes(no));
            return pendingActs.length > 0 || !accState.lotterySigned || !accState.lotteryClicked;
        });

        if (!hasPendingAccount) {
            $.log(`✅ 所有账号今日(${today})签到与抽奖均已完成，自动跳过以降低风控风险`);
            return;
        }

        // 启动随机抖动 3~12 秒（打破 Cron 精确整秒触发特征，同时兼顾圈X执行超时上限）
        const startJitter = Math.floor(Math.random() * 10) + 3;
        $.log(`🎲 防周期风控随机延迟启动 ${startJitter} 秒...\n`);
        await $.wait(startJitter * 1000);

        let executedCount = 0;
        for (let i = 0; i < userCookie.length; i++) {
            const user = { ...userCookie[i] }; // 浅拷贝避免会话级 Cookie 覆盖持久化结构
            const userName = user.userName || user.nick_name || `账号${i + 1}`;
            const accountId = getAccountId(user, i);
            const accState = getAccountState(dailyState, accountId);
            const pendingActivities = activityNos.filter(no => !accState.signedActivities.includes(no));

            if (pendingActivities.length === 0 && accState.lotterySigned && accState.lotteryClicked) {
                $.log(`✅ 【${userName}】今日(${today})签到与抽奖已全部完成，自动跳过\n`);
                continue;
            }

            if (executedCount > 0) {
                const accountDelay = Math.floor(Math.random() * 4) + 4;
                $.log(`💤 防风控冷却：休眠 ${accountDelay} 秒后切换到下一个账号...\n`);
                await $.wait(accountDelay * 1000);
            }
            executedCount++;

            $.log(`🚀 【${userName}】开始执行任务 (待签活动: ${pendingActivities.length}/${activityNos.length}, 抽奖签到: ${accState.lotterySigned ? '已完成' : '待执行'}, 抽奖: ${accState.lotteryClicked ? '已完成' : '待执行'})`);
            $.notifyMsg = [];
            $.ckStatus = true;
            $.title = "";
            $.avatar = "";

            // 1. 预热会话：先查询用户信息（校验登录态并模拟正常打开个人页）
            const userInfo = await getUserInfo(user);

            if ($.ckStatus) {
                // 2. 预热会话：动态获取页面与抽奖配置
                const newLotteryConfigs = await getLotteryConfigs(user);
                if (newLotteryConfigs && newLotteryConfigs.length > 0) {
                    lotteryConfigs = newLotteryConfigs;
                }

                // 预热后短暂随机等待，避免冷启动毫秒级直打风控接口
                const warmupDelay = Math.floor(Math.random() * 2) + 2;
                $.log(`⏳ 会话预热完成，等待 ${warmupDelay} 秒后执行任务...`);
                await $.wait(warmupDelay * 1000);

                // 3. 每日签到（仅执行今日尚未成功的活动，顺序随机打乱）
                let reward_num = 0;
                if (pendingActivities.length > 0) {
                    reward_num = await signin(user, pendingActivities, accState, dailyState);
                } else {
                    $.log(`✅ 每日签到今日已全部完成，跳过请求\n`);
                }

                if ($.ckStatus) {
                    // 4. 抽奖签到
                    if (!accState.lotterySigned) {
                        await lotterySignin(user, accState, dailyState);
                    } else {
                        $.log(`✅ 抽奖签到今日已完成，跳过请求\n`);
                    }

                    // 5. 抽奖
                    if (!accState.lotteryClicked) {
                        await lotteryClock(user, accState, dailyState);
                    } else {
                        $.log(`✅ 抽奖今日已完成，跳过请求\n`);
                    }

                    // 6. 查询最新珑珠余额
                    const balanceInfo = await getBalance(user);
                    const balance = balanceInfo?.balance ?? '-';

                    const nick_name = userInfo?.nick_name || userName;
                    const growth_value = userInfo?.growth_value ?? '-';
                    const level = userInfo?.level ?? '-';
                    const head_portrait = userInfo?.head_portrait || "";

                    const remainSign = activityNos.filter(no => !accState.signedActivities.includes(no)).length;
                    const statusSuffix = remainSign > 0 ? ` (尚有${remainSign}项待补签)` : '';

                    $.avatar = head_portrait;
                    $.title = `本次运行共获得 ${reward_num || 0} 积分${statusSuffix}`;
                    DoubleLog(`当前用户: ${nick_name}\n成长值: ${growth_value}  等级: V${level}  珑珠: ${balance}`);
                } else {
                    DoubleLog(`⛔️ 「${userName}」凭证失效或请求异常！`);
                }
            } else {
                DoubleLog(`⛔️ 「${userName}」凭证失效或请求异常！`);
            }

            // 保存今日最新进度
            saveDailyState(dailyState);

            // 7. 发送通知
            await sendMsg($.notifyMsg.join("\n"));
        }
    } catch (e) {
        throw e;
    }
}

// 签到（按活动所属端分别匹配 小程序 C2/C20400/source=5 与 App L0/L00602/source=2 请求头）
async function signin(user, targetActivityNos = activityNos, accState = null, dailyState = null) {
    try {
        const results = [];
        // 收敛重试策略：最多退避重试 1 次，避免被软风控后高频撞墙拉高风险分，长冷却补签交由后续兜底定时完成
        const maxRetries = 1;
        const shuffledActivities = shuffleArray(targetActivityNos);

        for (let idx = 0; idx < shuffledActivities.length; idx++) {
            const activityNo = shuffledActivities[idx];
            const cfg = activityConfigs.find(c => c.activity_no === activityNo) || {
                activity_no: activityNo,
                name: '每日签到',
                platform: 'mp',
                channel: user['x-lf-channel'] || 'C2',
                buCode: user['x-lf-bu-code'] || 'C20400',
                dxRiskSource: user['x-lf-dxrisk-source'] || '5'
            };
            const isAppAct = cfg.platform === 'app';
            const label = `${cfg.name}[${activityNo.slice(-6)}]`;

            const ua = isAppAct
                ? (user['app-user-agent'] || (user['user-agent'] && user['user-agent'].includes('supera') ? user['user-agent'] : '') || DEFAULT_APP_UA)
                : (user['mp-user-agent'] || (user['user-agent'] && !user['user-agent'].includes('supera') ? user['user-agent'] : '') || DEFAULT_MP_UA);
            const dxRiskToken = isAppAct
                ? (user['app-dxrisk-token'] || user['x-lf-dxrisk-token'] || '')
                : (user['mp-dxrisk-token'] || user['x-lf-dxrisk-token'] || '');
            const cookie = isAppAct
                ? (user['app-cookie'] || user.cookie || '')
                : (user['mp-cookie'] || user.cookie || '');
            const userToken = user['x-lf-usertoken'] || user.token;

            const headers = {
                'Host': 'gw2c-hw-open.longfor.com',
                'Accept': 'application/json, text/plain, */*',
                'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
                'X-LF-Bu-Code': cfg.buCode,
                'X-LF-Channel': cfg.channel,
                'X-LF-DXRisk-Token': dxRiskToken,
                'X-LF-DXRisk-Captcha-Token': 'undefined', // 对齐官方前端未触发滑块时的真实头格式
                'X-LF-DXRisk-Source': cfg.dxRiskSource,
                'X-GAIA-API-KEY': SIGNIN_GAIA_KEY,
                'X-LF-UserToken': userToken,
                'token': user.token,
                'Origin': 'https://longzhu.longfor.com',
                'Referer': 'https://longzhu.longfor.com/',
                'User-Agent': ua,
                'Sec-Fetch-Site': 'same-site',
                'Sec-Fetch-Mode': 'cors',
                'Sec-Fetch-Dest': 'empty',
                'Connection': 'keep-alive'
            };
            if (cookie) {
                headers['Cookie'] = cookie;
            }

            const opts = {
                url: "https://gw2c-hw-open.longfor.com/lmarketing-task-api-mvc-prod/openapi/task/v1/signature/clock",
                headers: headers,
                type: 'post',
                dataType: "json",
                body: {
                    'activity_no': activityNo
                }
            };

            let res = null;
            let riskCheck = null;

            for (let attempt = 0; attempt <= maxRetries; attempt++) {
                res = await fetch(opts);
                riskCheck = checkRiskOrError(res, cfg.name);

                // 若明确为凭证过期，直接中止当前活动重试
                if (!$.ckStatus || res?.http_status_code === 401) {
                    break;
                }

                // 命中可重试的软风控/限流/服务端临时错误，或业务返回未知非 0000 异常
                const isBusinessFail = res && res.code && res.code !== '0000';
                const shouldRetry = (riskCheck.isRetryable || (isBusinessFail && !riskCheck.isError)) && attempt < maxRetries;
                if (shouldRetry) {
                    const retryDelay = Math.floor(Math.random() * 4) + 4; // 收敛退避等待 4~7 秒
                    const reason = riskCheck.isError ? riskCheck.msg : `code=${res?.code}, message=${res?.message || '未知异常'}`;
                    $.log(`⚠️ ${label} 暂未成功(${reason})，${retryDelay} 秒后进行第 ${attempt + 1} 次重试...`);
                    await $.wait(retryDelay * 1000);
                    continue;
                }
                break;
            }

            if (riskCheck?.isError) {
                $.log(`⚠️ ${label} 异常: ${riskCheck.msg}（保留待下次定时补签）\n`);
            } else if (!res || res.code !== '0000') {
                // 严格校验业务状态码，彻底杜绝将失败误报为“今日已签到”
                $.log(`❌ ${label} 失败: code=${res?.code || '无'}, message=${res?.message || '未知错误'} | 原始响应: ${JSON.stringify(res)}\n`);
            } else if (res.data?.is_popup == 1) {
                const reward_num = res.data?.reward_info?.[0]?.reward_num || 0;
                results.push(reward_num);
                if (accState && !accState.signedActivities.includes(activityNo)) {
                    accState.signedActivities.push(activityNo);
                    if (dailyState) saveDailyState(dailyState);
                }
                $.log(`✅ ${label}: 成功, 获得 ${reward_num} 积分\n`);
            } else if (res.data?.is_popup == 0) {
                results.push(0);
                if (accState && !accState.signedActivities.includes(activityNo)) {
                    accState.signedActivities.push(activityNo);
                    if (dailyState) saveDailyState(dailyState);
                }
                $.log(`✅ ${label}: 今日已签到\n`);
            } else {
                $.log(`⚠️ ${label} 返回未知状态: ${JSON.stringify(res)}\n`);
            }

            if (idx < shuffledActivities.length - 1) {
                const delaySec = Math.floor(Math.random() * 3) + 2;
                $.log(`⏳ 防风控等待 ${delaySec} 秒...`);
                await $.wait(delaySec * 1000);
            }
        }
        return results.reduce((acc, cur) => acc + cur, 0);
    } catch (e) {
        $.log(`⛔️ 每日签到失败！${e.message || e}\n`);
        return 0;
    }
}

// 抽奖签到 (APP专属功能)
async function lotterySignin(user, accState = null, dailyState = null) {
    try {
        // 抽奖签到为 App 专属功能，采用 App 专属 UA 与 L0 珑珠渠道
        const ua = (user['app-user-agent'] || (user['user-agent'] && user['user-agent'].includes('supera') ? user['user-agent'] : '')) || DEFAULT_APP_UA;
        const buCode = 'L00602';
        const channel = 'L0';
        const gaiaKey = '2f9e3889-91d9-4684-8ff5-24d881438eaf';
        const authToken = user['authtoken'] || user['x-lf-usertoken'] || user.token;

        let allSuccess = true;
        for (const config of lotteryConfigs) {
            const { activity_no: activityNo, component_no: componentNo } = config;
            const headers = {
                'Host': 'gw2c-hw-open.longfor.com',
                'Content-Type': 'application/json',
                'Accept': 'application/json, text/plain, */*',
                'channel': channel,
                'bucode': buCode,
                'authtoken': authToken,
                'x-gaia-api-key': gaiaKey,
                'Origin': 'https://llt.longfor.com',
                'Referer': 'https://llt.longfor.com/',
                'User-Agent': ua,
                'X-LF-DXRisk-Source': '2', // App 端风控源为 2
                'Sec-Fetch-Site': 'same-site',
                'Sec-Fetch-Mode': 'cors',
                'Sec-Fetch-Dest': 'empty',
                'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
                'Connection': 'keep-alive'
            };
            const appCookie = user['app-cookie'] || user.cookie;
            const appDxRiskToken = user['app-dxrisk-token'] || user['x-lf-dxrisk-token'];
            if (appCookie) {
                headers['Cookie'] = appCookie;
            }
            if (appDxRiskToken) {
                headers['X-LF-DXRisk-Token'] = appDxRiskToken;
            }
            // 注意：不携带历史缓存的一次性 X-LF-DXRisk-Captcha-Token，避免重放拦截

            const opts = {
                url: "https://gw2c-hw-open.longfor.com/llt-gateway-prod/api/v1/activity/auth/lottery/sign",
                headers: headers,
                type: 'post',
                dataType: "json",
                body: {
                    "component_no": componentNo,
                    "activity_no": activityNo
                }
            };
            const res = await fetch(opts);
            const riskCheck = checkRiskOrError(res, "抽奖签到");
            const msgStr = String(res?.message || '');
            if (riskCheck.isError) {
                allSuccess = false;
                $.log(`⚠️ 抽奖签到异常: ${riskCheck.msg}\n`);
            } else if (res?.code === '0000') {
                $.log(`✅ 抽奖签到: 成功, 获得 ${res?.data?.chance ?? 1} 次抽奖机会\n`);
            } else if (/已签到|已参与|已完成|已领取|重复/.test(msgStr)) {
                $.log(`✅ 抽奖签到: ${msgStr}\n`);
            } else {
                allSuccess = false;
                $.log(`ℹ️ 抽奖签到: [code=${res?.code || '无'}] ${msgStr || '未获取到有效状态'}\n`);
            }

            const delaySec = Math.floor(Math.random() * 3) + 2;
            $.log(`⏳ 防风控等待 ${delaySec} 秒...`);
            await $.wait(delaySec * 1000);
        }
        if (allSuccess && accState) {
            accState.lotterySigned = true;
            if (dailyState) saveDailyState(dailyState);
        }
    } catch (e) {
        $.log(`⛔️ 抽奖签到失败！${e.message || e}\n`);
    }
}

// 抽奖 (APP专属功能)
async function lotteryClock(user, accState = null, dailyState = null) {
    try {
        const ua = (user['app-user-agent'] || (user['user-agent'] && user['user-agent'].includes('supera') ? user['user-agent'] : '')) || DEFAULT_APP_UA;
        const buCode = 'L00602';
        const channel = 'L0';
        const gaiaKey = '2f9e3889-91d9-4684-8ff5-24d881438eaf';
        const authToken = user['authtoken'] || user['x-lf-usertoken'] || user.token;

        let allSuccess = true;
        for (const config of lotteryConfigs) {
            const { activity_no: activityNo, component_no: componentNo } = config;
            const headers = {
                'Host': 'gw2c-hw-open.longfor.com',
                'Content-Type': 'application/json',
                'Accept': 'application/json, text/plain, */*',
                'channel': channel,
                'bucode': buCode,
                'authtoken': authToken,
                'x-gaia-api-key': gaiaKey,
                'Origin': 'https://llt.longfor.com',
                'Referer': 'https://llt.longfor.com/',
                'User-Agent': ua,
                'X-LF-DXRisk-Source': '2', // App 端风控源为 2
                'Sec-Fetch-Site': 'same-site',
                'Sec-Fetch-Mode': 'cors',
                'Sec-Fetch-Dest': 'empty',
                'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
                'Connection': 'keep-alive'
            };
            const appCookie = user['app-cookie'] || user.cookie;
            const appDxRiskToken = user['app-dxrisk-token'] || user['x-lf-dxrisk-token'];
            if (appCookie) {
                headers['Cookie'] = appCookie;
            }
            if (appDxRiskToken) {
                headers['X-LF-DXRisk-Token'] = appDxRiskToken;
            }
            // 注意：不携带历史缓存的一次性 X-LF-DXRisk-Captcha-Token，避免重放拦截

            const opts = {
                url: "https://gw2c-hw-open.longfor.com/llt-gateway-prod/api/v1/activity/auth/lottery/click",
                headers: headers,
                type: 'post',
                dataType: "json",
                body: {
                    "activity_no": activityNo,
                    "batch_no": "",
                    "component_no": componentNo
                }
            };
            const res = await fetch(opts);
            const riskCheck = checkRiskOrError(res, "抽奖");
            const msgStr = String(res?.message || '');
            if (riskCheck.isError) {
                allSuccess = false;
                $.log(`⚠️ 抽奖接口异常: ${riskCheck.msg}\n`);
            } else if (res?.code === '0000') {
                $.log(`🎉 抽奖成功: 获得 ${res?.data?.prize_name || '奖品'}\n`);
            } else if (/次数不足|机会不足|已用完|无抽奖|没有抽奖|次数为0|上限/.test(msgStr)) {
                $.log(`ℹ️ 抽奖: ${msgStr}\n`);
            } else {
                allSuccess = false;
                $.log(`ℹ️ 抽奖: [code=${res?.code || '无'}] ${msgStr || '未中奖或抽奖机会不足'}\n`);
            }

            const delaySec = Math.floor(Math.random() * 3) + 2;
            $.log(`⏳ 防风控等待 ${delaySec} 秒...`);
            await $.wait(delaySec * 1000);
        }
        if (allSuccess && accState) {
            accState.lotteryClicked = true;
            if (dailyState) saveDailyState(dailyState);
        }
    } catch (e) {
        $.log(`⛔️ 抽奖失败！${e.message || e}\n`);
    }
}

// 查询用户信息
async function getUserInfo(user) {
    try {
        const ua = user['user-agent'] || DEFAULT_UA;
        const buCode = user['x-lf-bu-code'] || '';
        const channel = user['x-lf-channel'] || '';
        // 会员中心 longzhu-api 固定专属网关 Key，不可被其他模块的 key 覆盖
        const gaiaKey = 'd1eb973c-64ec-4dbe-b23b-22c8117c4e8e';
        const userToken = user['x-lf-usertoken'] || user.token;

        const bodyData = {
            "token": user.token
        };
        if (channel) bodyData.channel = channel;
        if (buCode) bodyData.bu_code = buCode;

        const headers = {
            'User-Agent': ua,
            'Referer': 'https://servicewechat.com/wx50282644351869da/424/page-frame.html',
            'token': user.token,
            'X-Gaia-Api-Key': gaiaKey
        };
        if (user.cookie) headers['cookie'] = user.cookie;
        if (userToken) headers['x-lf-usertoken'] = userToken;
        if (channel) headers['x-lf-channel'] = channel;
        if (buCode) headers['x-lf-bu-code'] = buCode;

        const opts = {
            url: "https://longzhu-api.longfor.com/lmember-member-open-api-prod/api/member/v1/mine-info",
            headers: headers,
            type: 'post',
            dataType: "json",
            body: bodyData
        };
        const res = await fetch(opts);
        const data = res?.data || {};

        // 兼容多层级及不同字段命名 (snake_case / camelCase / member_info 嵌套)
        const growth_value = data.growth_value ?? data.growthValue ?? data.growth ?? data.user_growth ?? data.member_info?.growth_value ?? data.member_info?.growthValue;
        const level = data.level ?? data.member_level ?? data.memberLevel ?? data.level_name ?? data.levelName ?? data.member_info?.level ?? data.member_info?.member_level;
        const nick_name = data.nick_name ?? data.nickname ?? data.userName ?? data.name ?? data.member_info?.nick_name;
        const head_portrait = data.head_portrait ?? data.headPortrait ?? data.avatar ?? data.avatar_url ?? data.member_info?.head_portrait;

        if (res?.code === '0000') {
            $.log(`🎉 查询用户信息成功: 成长值: ${growth_value ?? '-'}, 等级: V${level ?? '-'}\n`);
        } else {
            $.log(`⚠️ 查询用户信息接口响应: code=${res?.code || '未知'}, message=${res?.message || '无消息'}\n`);
        }

        return {
            ...data,
            growth_value: growth_value,
            level: level,
            nick_name: nick_name,
            head_portrait: head_portrait
        };
    } catch (e) {
        $.log(`⛔️ 查询用户信息失败！${e.message || e}\n`);
        return null;
    }
}

// 查询珑珠
async function getBalance(user) {
    try {
        const ua = user['user-agent'] || DEFAULT_UA;
        const opts = {
            url: "https://gw2c-hw-open.longfor.com/supera/member/api/bff/pages/v1_25_0/v2/user-lz-balance",
            headers: {
                'User-Agent': ua,
                'cookie': user.cookie,
                "Host": "gw2c-hw-open.longfor.com",
                "X-LF-Channel": user['x-lf-channel'] || 'L0',
                "X-LF-Bucode": user['x-lf-bu-code'] || 'L00602',
                "lmToken": user.token
            },
            type: 'get',
            dataType: "json"
        };
        const res = await fetch(opts);
        const balance = res?.data?.balance ?? 0;
        const expiring_lz = res?.data?.expiringlz ?? 0;
        $.log(`🎉 ${res?.code === '0000' ? '您当前珑珠: ' + balance + ', 即将过期: ' + expiring_lz : (res?.message || '查询珑珠完成')}\n`);
        return res?.data;
    } catch (e) {
        $.log(`⛔️ 查询用户珑珠失败！${e.message || e}\n`);
        return null;
    }
}

// 查找 page/info 返回数据中的抽奖组件 (turntablecom / drawcom / lotterycom 等)
function findComponentNoInData(data, targetNames = ['turntablecom', 'drawcom', 'lotterycom']) {
    if (!data || typeof data !== 'object') return null;
    const names = Array.isArray(targetNames) ? targetNames : [targetNames];
    if (Array.isArray(data)) {
        for (const item of data) {
            const matched = findComponentNoInData(item, names);
            if (matched) return matched;
        }
        return null;
    }
    if (names.includes(data.comName) && data.data?.component_no) {
        return data.data.component_no;
    }
    // 直接有 component_no 且属于抽奖组件类型
    if (data.component_no && names.includes(data.component_type)) {
        return data.component_no;
    }
    for (const key of Object.keys(data)) {
        const matched = findComponentNoInData(data[key], names);
        if (matched) return matched;
    }
    return null;
}

// 动态获取抽奖配置
async function getLotteryConfigs(user) {
    try {
        const ua = (user['app-user-agent'] || (user['user-agent'] && user['user-agent'].includes('supera') ? user['user-agent'] : '')) || DEFAULT_APP_UA;
        // L0mine 是珑珠会员中心个人主页配置，Bucode 固定必须为 L00602
        const opts = {
            url: "https://gw2c-hw-open.longfor.com/supera/member/api/bff/pages/v1_26_0/publicApi/v1/pageConfig",
            headers: {
                'User-Agent': ua,
                'X-LF-Api-Version': 'v1_26_0',
                'X-LF-Bucode': 'L00602'
            },
            type: 'post',
            dataType: "json",
            body: {
                "pageCode": "L0mine"
            }
        };
        const res = await fetch(opts);
        if (res?.data?.components) {
            const components = res.data.components;
            for (const comp of components) {
                if (!comp.children || !Array.isArray(comp.children)) continue;
                for (const child of comp.children) {
                    // 必须同时满足：任务名包含“抽奖” 且 跳转链接是 llt 抽奖域名，防止误抓其他非抽奖营销活动
                    const isLotteryName = child.taskName && /抽奖/.test(child.taskName);
                    const isLotteryUrl = typeof child.jumpUrl === 'string' && child.jumpUrl.includes('llt.longfor.com');
                    if (isLotteryName && isLotteryUrl) {
                        const url = child.jumpUrl;
                        const match = url.match(/llt\.longfor\.com\/([^\/]+)\/([^\/]+)\//);
                        if (match) {
                            const activity_no = match[1];
                            const page_no = match[2];
                            const pageInfoUrl = `https://gw2c-hw-open.longfor.com/llt-gateway-prod/api/v1/page/info?activityNo=${activity_no}&pageNo=${page_no}`;
                            // 抽奖网关 llt-gateway-prod 专属 API Key，不可被用户抓包中其他模块 key 覆盖
                            const lltGaiaKey = '2f9e3889-91d9-4684-8ff5-24d881438eaf';
                            const pageInfoRes = await fetch({
                                url: pageInfoUrl,
                                headers: {
                                    'User-Agent': ua,
                                    'Host': 'gw2c-hw-open.longfor.com',
                                    'cookie': user.cookie,
                                    'X-Gaia-Api-Key': lltGaiaKey
                                },
                                type: 'get',
                                dataType: 'json'
                            });
                            let searchData = pageInfoRes?.data;
                            if (searchData?.info && typeof searchData.info === 'string') {
                                try {
                                    const parsedInfo = JSON.parse(searchData.info);
                                    searchData = { ...searchData, info: parsedInfo };
                                } catch (e) {
                                    $.log(`⚠️ info 字段解析失败: ${e.message}`);
                                }
                            }
                            const component_no = findComponentNoInData(searchData);
                            if (component_no) {
                                $.log(`🎉 获取最新抽奖配置成功: activity_no=${activity_no}, component_no=${component_no}\n`);
                                return [{ activity_no, component_no }];
                            }
                            $.log(`ℹ️ 获取抽奖配置完成(回退pageNo): activity_no=${activity_no}, component_no=${page_no}\n`);
                            return [{ activity_no, component_no: page_no }];
                        }
                    }
                }
            }
        }
        $.log(`ℹ️ 未从远程拉取到抽奖组件配置，沿用预设配置\n`);
        return [];
    } catch (e) {
        $.log(`⚠️ 获取抽奖配置失败，沿用预设配置: ${e.message || e}\n`);
        return [];
    }
}

// 获取Cookie与抓包更新（App 端与小程序端独立隔离存储，互不覆盖）
async function getCookie() {
    try {
        if ($request && $request.method === 'OPTIONS') return;

        const header = ObjectKeys2LowerCase($request.headers);
        const authToken = header.token || header.authtoken || header['x-lf-usertoken'];
        if (!header.cookie && !authToken) throw new Error("获取Cookie错误，缺少有效凭据");

        const isApp = Boolean(
            (header['user-agent'] && header['user-agent'].includes('supera')) ||
            header['x-lf-dxrisk-source'] === '2' ||
            (header['channel'] || header['x-lf-channel']) === 'L0'
        );

        const newData = {
            "userName": authToken || "龙湖用户",
            'token': authToken || '',
            'authtoken': authToken || '',
            'x-lf-usertoken': authToken || '',
            "x-lf-channel": header['channel'] || header['x-lf-channel'] || (isApp ? 'L0' : 'C2'),
            "x-lf-bu-code": header['bucode'] || header['x-lf-bu-code'] || (isApp ? 'L00602' : 'C20400'),
            'x-lf-dxrisk-source': header['x-lf-dxrisk-source'] || (isApp ? '2' : '5'),
            'user-agent': header['user-agent'] || (isApp ? DEFAULT_APP_UA : DEFAULT_MP_UA)
        };
        if (header.cookie) newData['cookie'] = header.cookie;
        if (header['x-lf-dxrisk-token']) newData['x-lf-dxrisk-token'] = header['x-lf-dxrisk-token'];
        if (header['x-gaia-api-key']) newData['x-gaia-api-key'] = header['x-gaia-api-key'];

        // 按端独立存储 UA、风控 Token 与 Cookie，防止小程序与 App 抓包互相覆盖
        if (isApp) {
            if (header['user-agent']) newData['app-user-agent'] = header['user-agent'];
            if (header['x-lf-dxrisk-token']) newData['app-dxrisk-token'] = header['x-lf-dxrisk-token'];
            if (header.cookie) newData['app-cookie'] = header.cookie;
        } else {
            if (header['user-agent']) newData['mp-user-agent'] = header['user-agent'];
            if (header['x-lf-dxrisk-token']) newData['mp-dxrisk-token'] = header['x-lf-dxrisk-token'];
            if (header.cookie) newData['mp-cookie'] = header.cookie;
        }
        // 明确不持久化一次性验证码票据 x-lf-dxrisk-captcha-token

        const index = userCookie.findIndex(e =>
            (newData.token && (e.token === newData.token || e.authtoken === newData.token)) ||
            (newData.cookie && e.cookie === newData.cookie)
        );
        if (index !== -1) {
            const merged = { ...userCookie[index], ...newData };
            delete merged['x-lf-dxrisk-captcha-token']; // 顺手清理老数据中残留的过期验证码票据
            userCookie[index] = merged;
        } else {
            userCookie.push(newData);
        }
        $.setjson(userCookie, ckName);
        $.msg($.name, `🎉获取Cookie成功!`, `已同步保存最新设备与风控凭据${isApp ? '(App端)' : '(小程序端)'}`);
    } catch (e) {
        throw e;
    }
}

// 主程序执行入口
!(async () => {
    try {
        if (typeof $request !== "undefined") {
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
        $.done({ ok: 1 });
    });

function getDateTime() {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

/** ---------------------------------固定不动区域----------------------------------------- */
//prettier-ignore
async function sendMsg(a) { a && ($.isNode() ? (notify ? await notify.sendNotify($.name, a) : $.log(a)) : $.msg($.name, $.title || "", a, { "media-url": $.avatar })) }
function DoubleLog(o) { o && ($.log(`${o}`), $.notifyMsg.push(`${o}`)) };
function debug(g, e = "debug") { "true" === $.is_debug && ($.log(`\n-----------${e}------------\n`), $.log("string" == typeof g ? g : $.toStr(g) || `debug error => t=${g}`), $.log(`\n-----------${e}------------\n`)) }
//From xream's ObjectKeys2LowerCase
function ObjectKeys2LowerCase(obj) { return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])) };

//From sliverkiss's Request (增强响应状态与风控信息解析)
async function Request(t) {
    "string" == typeof t && (t = { url: t });
    try {
        if (!t?.url) throw new Error("[发送请求] 缺少 url 参数");
        let { url: o, type: e, headers: r = {}, body: s, params: a, dataType: n = "form", resultType: u = "data" } = t;
        const qs = a ? $.queryStr(a) : "";
        const p = e ? e?.toLowerCase() : "body" in t ? "post" : "get",
            c = o.concat("post" === p && qs ? "?" + qs : ""),
            i = t.timeout ? $.isSurge() ? t.timeout / 1e3 : t.timeout : 1e4;
        "json" === n && (r["Content-Type"] = "application/json;charset=UTF-8");
        const y = s && "form" == n ? $.queryStr(s) : $.toStr(s);
        const { type: _, ...rest } = t;
        const l = { ...rest, ...t?.opts ? t.opts : {}, url: c, headers: r, ..."post" === p && { body: y }, ..."get" === p && a && { params: a }, timeout: i };
        let m;
        if ($.isNode()) {
            const got = require("got");
            const requestPromise = got[p](l).then((t => {
                const { statusCode: r, headers: a, body: o } = t;
                const parsed = $.toObj(o) || o;
                return (typeof parsed === 'object' && parsed !== null) ? { http_status_code: r, ...parsed } : parsed;
            })).catch((t => {
                const statusCode = t.response?.statusCode;
                const errBody = t.response?.body ? ($.toObj(t.response.body) || t.response.body) : null;
                $.log(`❌ 请求发起失败！HTTP: ${statusCode || 'ERR'} 原因为：${t.message}`);
                if (errBody && typeof errBody === 'object') {
                    return { http_status_code: statusCode, ...errBody };
                }
                return { http_status_code: statusCode, code: `HTTP_${statusCode || 500}`, message: t.message };
            }));
            m = requestPromise;
        } else {
            m = $.http[p.toLowerCase()](l).then((t => {
                const body = "data" == u ? $.toObj(t.body) || t.body : $.toObj(t) || t;
                const status = t.status || t.statusCode;
                return (typeof body === 'object' && body !== null) ? { http_status_code: status, ...body } : body;
            })).catch((t => {
                $.log(`❌ 请求发起失败！原因为：${t}`);
                return { code: 'REQUEST_FAILED', message: String(t) };
            }));
        }
        return Promise.race([new Promise(((t, o) => setTimeout((() => o(new Error("当前请求已超时"))), i))), m]);
    } catch (t) {
        console.log(`❌ 请求异常：${t}`);
        return null;
    }
}

//From chavyleung's Env.js
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
