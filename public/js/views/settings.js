/** 设置：站点、账号登录、外观与阅读、添加到主屏幕、关于 */

import { el, icon, clear, toast } from '../util.js';
import { settings, saveSettings, clearRecent } from '../store.js';
import * as api from '../api.js';
import { diagBox, diagItem, getDiags, clearDiags } from '../diag.js';

export async function mount(ctx) {
  const { shell, container } = ctx;
  shell.setTabs('settings', true);
  shell.setTitle('设置');
  shell.setBack(false);
  shell.setActions([]);

  let destroyed = false;
  let status = null;
  let statusError = '';
  try { status = await api.getStatus(); } catch (e) { statusError = e.message || '无法连接本机服务'; }
  if (destroyed) return;

  container.textContent = '';
  container.scrollTop = 0;

  const statusEl = el('div', { class: 'acc-status' });
  const accountBox = el('div', { class: 'acc-box' });
  const cookieDetail = el('details', { class: 'acc-cookies' });
  const aboutServerEl = el('div', { class: 'about-server' });

  function renderStatus() {
    clear(statusEl);
    clear(aboutServerEl);
    if (!status) {
      statusEl.append(el('span', { class: 'status-pill warn' }, el('i', { class: 'dot' }), '本机服务未连接'));
      statusEl.append(el('div', { class: 'acc-hint', text: statusError || '请确认已运行 node server/server.mjs' }));
      return;
    }
    if (status.loggedIn) {
      statusEl.append(el('span', { class: 'status-pill ok' }, el('i', { class: 'dot' }), `已登录 · 会员 #${status.memberId || '?'}`));
      if (status.hasIgneous) statusEl.append(el('span', { class: 'mini-tag', text: 'igneous ✓ 里站可用' }));
      else statusEl.append(el('span', { class: 'mini-tag muted', text: '无 igneous（里站可能不可用）' }));
    } else {
      statusEl.append(el('span', { class: 'status-pill' }, el('i', { class: 'dot' }), '未登录'));
      statusEl.append(el('span', { class: 'acc-hint', text: '登录后可同步云端收藏' }));
    }
    const px = status.proxy && typeof status.proxy === 'object' ? status.proxy : { source: 'none', url: '' };
    let proxyText = '直连（未检测到代理）';
    if (px.source === 'env') proxyText = `上游代理（EH_PROXY）${px.url || ''}`;
    else if (px.source === 'system') proxyText = `系统代理 ${px.url || ''}`;
    else if (px.source && px.source.startsWith('auto')) proxyText = `自动识别代理 ${px.url || ''}`;
    else if (px.source === 'ios') proxyText = 'iOS 系统网络（App 内直连，跟随系统 VPN/代理）';
    else if (typeof status.proxy === 'string' && status.proxy === 'custom') proxyText = '已配置上游代理';
    aboutServerEl.append(
      el('span', { text: `本机代理：${proxyText}` }),
      el('span', { text: `Cookie 数：${status.cookieCount || 0}` }),
    );
  }

  function renderAccountBox() {
    clear(accountBox);
    if (!status) return;
    if (status.loggedIn) {
      accountBox.append(el('div', { class: 'acc-row' },
        el('div', { class: 'acc-desc', text: '收藏夹、会员页等需要登录的页面已可访问。如需切换账号，先退出再登录。' }),
        el('button', {
          class: 'btn btn-ghost btn-sm danger', attrs: { type: 'button' },
          onclick: async () => {
            try {
              const res = await api.logout();
              status = res.status ? { ...status, ...res.status } : await api.getStatus();
              renderStatus();
              renderAccountBox();
              toast('已退出登录');
            } catch (e) { toast('退出失败：' + (e.message || e), 'error'); }
          },
        }, '退出登录'),
      ));
      return;
    }
    // 登录表单
    const user = el('input', { class: 'input', type: 'text', placeholder: '用户名 / 邮箱', attrs: { autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false' } });
    const pass = el('input', { class: 'input', type: 'password', placeholder: '密码', attrs: { autocomplete: 'current-password' } });
    const errEl = el('div', { class: 'acc-error hidden' });
    const btn = el('button', { class: 'btn btn-primary', attrs: { type: 'submit' } }, '登录');
    const form = el('form', {
      class: 'login-form',
      onsubmit: async (e) => {
        e.preventDefault();
        if (!user.value.trim() || !pass.value) { errEl.textContent = '请输入账号和密码'; errEl.classList.remove('hidden'); return; }
        btn.disabled = true; btn.textContent = '登录中…'; errEl.classList.add('hidden');
        try {
          const res = await api.login(user.value.trim(), pass.value);
          if (res.ok) {
            pass.value = '';
            toast(`登录成功，欢迎 ${res.name || ''}`);
            status = await api.getStatus().catch(() => status);
            renderStatus(); renderAccountBox();
          } else {
            errEl.textContent = (res.error || '登录失败') + (res.hint ? '\n' + res.hint : ''); errEl.classList.remove('hidden');
          }
        } catch (e2) {
          errEl.textContent = '登录请求失败：' + (e2.message || e2); errEl.classList.remove('hidden');
        } finally {
          btn.disabled = false; btn.textContent = '登录';
        }
      },
    }, user, pass, btn, errEl);
    accountBox.append(form);
    accountBox.append(el('div', { class: 'acc-hint', text: '使用 E-Hentai 论坛账号登录；凭据只发送到 forums.e-hentai.org，Cookie 保存在本机 data/cookies.json。' }));
  }

  /* ---------- 通用控件 ---------- */
  const card = (title, ...children) => el('section', { class: 'set-card' },
    title ? el('h2', { class: 'set-card-title', text: title }) : null,
    ...children,
  );
  const row = (label, control, desc) => el('div', { class: 'set-row' },
    el('div', { class: 'set-row-main' },
      el('div', { class: 'set-label', text: label }),
      desc ? el('div', { class: 'set-desc', text: desc }) : null,
    ),
    el('div', { class: 'set-control' }, control),
  );
  const switchControl = (checked, onChange) => {
    const input = el('input', { type: 'checkbox', checked, onchange: () => onChange(input.checked) });
    return el('label', { class: 'switch' }, input, el('span', { class: 'switch-track' }, el('span', { class: 'switch-knob' })));
  };
  const selectControl = (options, value, onChange) => {
    const sel = el('select', { class: 'select', onchange: () => onChange(sel.value) });
    for (const o of options) sel.append(el('option', { value: String(o.value), text: o.label }));
    sel.value = String(value);
    return sel;
  };

  /* ---------- 1. 服务器与账号 ---------- */
  renderStatus();
  renderAccountBox();

  const siteSeg = el('div', { class: 'segmented', attrs: { role: 'radiogroup', 'aria-label': '站点' } });
  const siteOptions = [
    { value: 'e', label: '表站 e-hentai', hint: 'e-hentai.org' },
    { value: 'ex', label: '里站 exhentai', hint: 'exhentai.org' },
  ];
  function renderSiteSeg() {
    clear(siteSeg);
    for (const o of siteOptions) {
      const active = settings.site === o.value;
      siteSeg.append(el('button', {
        class: `seg-btn ${active ? 'active' : ''}`.trim(),
        attrs: { type: 'button', role: 'radio', 'aria-checked': active ? 'true' : 'false', title: o.hint },
        onclick: () => {
          if (settings.site === o.value) return;
          saveSettings({ site: o.value });
          renderSiteSeg();
          toast(`已切换到 ${o.label}`);
        },
      }, o.label));
    }
  }
  renderSiteSeg();

  // 手动 Cookie
  const cookieInput = el('textarea', {
    class: 'textarea', rows: 3,
    placeholder: 'ipb_member_id=...; ipb_pass_hash=...; igneous=...',
    attrs: { spellcheck: 'false', autocapitalize: 'off' },
  });
  const cookieBtn = el('button', {
    class: 'btn btn-ghost btn-sm', attrs: { type: 'button' },
    onclick: async () => {
      const raw = cookieInput.value.trim();
      if (!raw) { toast('请先粘贴 Cookie', 'error'); return; }
      cookieBtn.disabled = true;
      try {
        const res = await api.importCookies(raw);
        if (res.ok) {
          cookieInput.value = '';
          status = await api.getStatus().catch(() => status);
          renderStatus(); renderAccountBox();
          toast(`已导入 ${res.count} 项 Cookie`);
        } else {
          toast(res.error || '导入失败', 'error');
        }
      } catch (e) { toast('导入失败：' + (e.message || e), 'error'); }
      finally { cookieBtn.disabled = false; }
    },
  }, '导入 Cookie');
  cookieDetail.append(
    el('summary', {}, '手动导入 Cookie（可选）'),
    el('div', { class: 'acc-desc', text: '如果不想在网页里输入密码，可以在浏览器登录 E-Hentai 后复制 Cookie 粘贴到这里。里站需要 igneous。' }),
    cookieInput,
    el('div', { class: 'acc-row-end' }, cookieBtn),
  );

  container.append(
    card('服务器与账号',
      el('div', { class: 'set-block' },
        el('div', { class: 'set-label' }, '内容站点'),
        siteSeg,
        el('div', { class: 'set-desc', text: '首页、热门、搜索、详情都按所选站点实时请求。里站需要账号具备里站权限，且依赖 igneous Cookie。' }),
      ),
      el('div', { class: 'set-sep' }),
      el('div', { class: 'set-block' }, statusEl, accountBox, cookieDetail),
    ),
  );

  /* ---------- 2. 外观与阅读 ---------- */
  container.append(
    card('外观与阅读',
      row('主题', selectControl([
        { value: 'dark', label: '深色' },
        { value: 'light', label: '浅色' },
        { value: 'auto', label: '跟随系统' },
      ], settings.theme, (v) => saveSettings({ theme: v }))),
      row('列表优先显示日文标题', switchControl(settings.showJpn, (v) => saveSettings({ showJpn: v })), '对应 EhViewer 的“显示日文标题”'),
      row('缩略图分辨率', selectControl([
        { value: 0, label: '保持原样' },
        { value: 1, label: '250px' },
        { value: 2, label: '300px' },
      ], settings.thumbRes, (v) => saveSettings({ thumbRes: Number(v) }))),
      row('阅读器预加载页数', selectControl([1, 2, 3, 4].map((n) => ({ value: n, label: `${n} 页` })), settings.preload, (v) => saveSettings({ preload: Number(v) }))),
    ),
  );

  /* ---------- 3. 添加到主屏幕 ---------- */
  const uploadUrl = `${location.origin}/webclip.mobileconfig`;
  const copyBtn = el('button', {
    class: 'btn btn-ghost btn-sm', attrs: { type: 'button' },
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(`${location.origin}/`);
        toast('已复制本机地址');
      } catch (_) { toast('复制失败，请手动选择文本复制', 'error'); }
    },
  }, '复制地址');
  if (!window.__EH_NATIVE__) {
    container.append(
      card('添加到主屏幕',
        el('ol', { class: 'howto' },
          el('li', {}, '让 iPhone 与运行本服务的电脑处于同一 Wi-Fi，Safari 打开 ', el('code', { text: `${location.origin}/` })),
          el('li', {}, '点底部「分享」按钮 → 「添加到主屏幕」→ 图标名可改为 EhViewer → 添加'),
          el('li', {}, '或者下载 WebClip 描述文件：'),
        ),
        el('div', { class: 'webclip-row' },
          el('a', { class: 'btn btn-primary btn-sm', href: uploadUrl, attrs: { download: 'ehviewer-webclip.mobileconfig' } }, icon('down'), '下载 WebClip 描述文件'),
          copyBtn,
        ),
        el('div', { class: 'set-desc', text: '描述文件内含一个 WebClip：URL 指向本机服务当前局域网地址，安装后桌面会出现全屏图标，效果与 Safari「添加到主屏幕」相同。iPhone 上打开 .mobileconfig 后到「设置」里确认安装即可。' }),
      ),
    );
  }

  /* ---------- 4. 数据 ---------- */
  container.append(
    card('本地数据',
      row('清除阅读记录', el('button', {
        class: 'btn btn-ghost btn-sm', attrs: { type: 'button' },
        onclick: () => {
          try {
            Object.keys(localStorage).filter((k) => k.startsWith('ehviewer-web.') && k !== 'ehviewer-web.settings.v1').forEach((k) => localStorage.removeItem(k));
            clearRecent();
            toast('已清除本地记录');
          } catch (_) { toast('清除失败', 'error'); }
        },
      }, '清除')),
      el('div', { class: 'set-desc pad', text: '包括阅读进度、最近阅读、搜索历史；不会影响已登录的 Cookie。' }),
    ),
  );

  /* ---------- 4.5 网络诊断 ---------- */
  const diagListEl = el('div', { class: 'diag-list' });
  function renderDiagList() {
    clear(diagListEl);
    const list = getDiags();
    if (!list.length) { diagListEl.append(el('div', { class: 'set-desc pad', text: '暂无请求记录。' })); return; }
    for (const d of list.slice(0, 10)) diagListEl.append(diagItem(d));
  }
  container.append(
    card('网络诊断（最近请求）',
      diagListEl,
      el('div', { class: 'set-desc pad', text: '记录最近 20 次页面请求：状态码、字节数、耗时、最终地址（含重定向）、发送的 Cookie 名、页面标题与开头文字。画廊解析失败或搜索无结果时，展开对应条目截图即可定位。' }),
      el('div', { class: 'diag-actions' },
        el('button', {
          class: 'btn btn-ghost btn-sm', attrs: { type: 'button' },
          onclick: () => { clearDiags(); renderDiagList(); toast('已清空诊断'); },
        }, '清空诊断记录'),
      ),
    ),
  );
  renderDiagList();

  /* ---------- 5. 关于 ---------- */
  container.append(
    card('关于',
      el('div', { class: 'about-line' }, el('b', { text: 'EhViewer Web' }), el('span', { class: 'mini-tag', text: window.__EH_NATIVE__ ? 'v1.0.3 · iOS' : 'v1.0.3 · PWA' })),
      el('div', { class: 'set-desc pad', text: window.__EH_NATIVE__ ? '把 EhViewer（Android，GPLv3）的解析规则搬到 iOS 原生壳：服务器同步信息（首页 / 热门 / 收藏）优先，站内搜索次之；页面与图床由 App 内置网络层代取。' : '把 EhViewer（Android，GPLv3）的解析规则搬到网页：服务器同步信息（首页 / 热门 / 收藏）优先，站内搜索次之；页面由本机 Node 代理代取，规避浏览器跨域与图床防盗链。' }),
      aboutServerEl,
      el('div', { class: 'set-desc pad', text: '本项目基于 GPLv3 发布，解析规则参考 EhViewer_CN_SXJ（BiLi_PC_Gamer 分支）。' }),
    ),
  );
  renderStatus();

  return () => { destroyed = true; };
}
