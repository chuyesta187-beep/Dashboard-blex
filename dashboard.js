// Compatibilidad de plataformas de My Support.
(async () => {
  const gate = document.getElementById('android-version-gate');
  const message = document.getElementById('android-version-message');
  const securityGate = document.getElementById('security-gate');
  if (!gate) return;
  if (securityGate) securityGate.hidden = true;
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  let version = '';
  if (isAndroid) {
    const match = ua.match(/Android[\s/]([0-9]+(?:\.[0-9]+)*)/i);
    if (match) version = match[1];
    if (!version && navigator.userAgentData?.getHighEntropyValues) {
      try {
        const info = await navigator.userAgentData.getHighEntropyValues(['platformVersion']);
        version = info.platformVersion || '';
      } catch (_) {}
    }
    const major = version ? Number.parseInt(version.split('.')[0], 10) : NaN;
    if (!Number.isFinite(major) || major < 12) {
      message.textContent = Number.isFinite(major)
        ? 'Tu dispositivo utiliza Android ' + major + '. Para entrar necesitas Android 12 o superior.'
        : 'No se pudo comprobar la versión de Android. My Support requiere Android 12 o superior.';
      document.documentElement.classList.add('android-version-blocked');
      gate.hidden = false;
      gate.style.setProperty('display', 'grid', 'important');
      gate.style.setProperty('z-index', '2147483647', 'important');
      if (securityGate) {
        securityGate.hidden = true;
        securityGate.style.setProperty('display', 'none', 'important');
      }
      return;
    }
  }
  // Los navegadores no exponen de forma fiable la compilación exacta de iOS/Windows.
  // Se permite el acceso a esas plataformas para evitar bloqueos falsos.
  gate.hidden = true;
  document.documentElement.classList.remove('android-version-blocked');
  if (securityGate) securityGate.hidden = false;
})();

// Verificación de acceso propia de My Support.
// Comprueba respuesta del servidor, latencia de red y FPS del navegador.
(() => {
  const gate = document.getElementById('security-gate');
  const checkbox = document.getElementById('security-human-check');
  const progress = document.getElementById('security-progress');
  const statusTitle = document.getElementById('security-status-title');
  const statusMessage = document.getElementById('security-status-message');
  if (!gate || !checkbox || !progress) return;

  const verifiedKey = 'mysupport-security-verified-at';
  const awayKey = 'mysupport-security-away-at';
  const awayLimit = 60 * 1000;
  let verifyTimer = null;
  let verified = false;
  const rows = {
    server: document.getElementById('security-server-result'),
    internet: document.getElementById('security-internet-result'),
    fps: document.getElementById('security-fps-result'),
    graphics: document.getElementById('security-graphics-result')
  };

  const deviceRow = document.getElementById('security-device-result');
  function detectAndOptimizeDevice() {
    const ua = navigator.userAgent || '';
    const platform = navigator.userAgentData?.platform || navigator.platform || '';
    const mobile = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    let device = mobile ? 'Dispositivo móvil' : 'Computador';
    if (/iPhone/i.test(ua)) device = 'iPhone';
    else if (/iPad/i.test(ua)) device = 'iPad';
    else if (/Android/i.test(ua)) device = /Tablet/i.test(ua) ? 'Tablet Android' : 'Teléfono Android';
    else if (/Windows/i.test(ua)) device = 'PC Windows';
    else if (/Macintosh|Mac OS/i.test(ua)) device = 'Mac';
    else if (/Linux/i.test(ua)) device = 'PC Linux';
    const memory = Number(navigator.deviceMemory) || 0;
    const cores = Number(navigator.hardwareConcurrency) || 0;
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const saveData = Boolean(connection && connection.saveData);
    const slowNetwork = Boolean(connection && /slow-2g|2g/.test(connection.effectiveType || ''));
    const smallScreen = Math.min(screen.width || innerWidth, screen.height || innerHeight) <= 430;
    const low = (memory > 0 && memory <= 4) || (cores > 0 && cores <= 4) || saveData || slowNetwork;
    const veryLow = (memory > 0 && memory <= 2) || (cores > 0 && cores <= 2) || saveData;
    const tier = veryLow ? 'básico' : low || mobile || smallScreen ? 'equilibrado' : 'alto';
    document.documentElement.classList.toggle('device-optimized', tier !== 'alto');
    document.documentElement.classList.toggle('device-ultra-optimized', veryLow);
    const profile = {device, tier, memory: memory || null, cores: cores || null, saveData};
    window.__mySupportDeviceProfile = profile;
    if (deviceRow) {
      const specs = [memory ? memory + ' GB RAM aprox.' : null, cores ? cores + ' núcleos lógicos' : null].filter(Boolean);
      deviceRow.textContent = device + ' · modo ' + tier + (specs.length ? ' · ' + specs.join(' · ') : '');
      deviceRow.dataset.state = 'ok';
    }
    return profile;
  }
  const initialDeviceProfile = detectAndOptimizeDevice();
  if (navigator.userAgentData?.getHighEntropyValues) {
    navigator.userAgentData.getHighEntropyValues(['model', 'platformVersion']).then(info => {
      if (info.model) {
        initialDeviceProfile.device = info.model;
        window.__mySupportDeviceProfile = initialDeviceProfile;
        if (deviceRow) deviceRow.textContent = info.model + ' · modo ' + initialDeviceProfile.tier;
      }
    }).catch(() => {});
  }

  function readNumber(key) {
    try { return Number(sessionStorage.getItem(key) || 0); } catch (_) { return 0; }
  }
  function writeNumber(key, value) {
    try { sessionStorage.setItem(key, String(value)); } catch (_) {}
  }
  function removeKey(key) {
    try { sessionStorage.removeItem(key); } catch (_) {}
  }
  function setResult(key, message, state) {
    const row = rows[key];
    if (!row) return;
    row.textContent = message;
    row.dataset.state = state || 'pending';
  }
  function showGate() {
    clearTimeout(verifyTimer);
    verified = false;
    removeKey(verifiedKey);
    checkbox.checked = false;
    checkbox.disabled = false;
    progress.hidden = true;
    gate.hidden = false;
    gate.classList.remove('security-complete');
    Object.keys(rows).forEach(key => setResult(key, 'Pendiente', 'pending'));
  }
  function hideGate() {
    gate.hidden = true;
    verified = true;
    removeKey(awayKey);
    writeNumber(verifiedKey, Date.now());
  }
  function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

  async function checkServer() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('/api/health?security_check=' + Date.now(), {
        method: 'GET', cache: 'no-store', signal: controller.signal
      });
      return {ok: response.ok, latency: null};
    } finally {
      clearTimeout(timeout);
    }
  }
  async function checkInternet() {
    if (!navigator.onLine) throw new Error('Sin conexión');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const started = performance.now();
    try {
      const response = await fetch('/api/health?network_check=' + Date.now(), {
        method: 'GET', cache: 'no-store', signal: controller.signal
      });
      if (!response.ok) throw new Error('El servidor no respondió correctamente');
      return Math.round(performance.now() - started);
    } finally {
      clearTimeout(timeout);
    }
  }
  async function checkFPS() {
    return new Promise(resolve => {
      const frameTimes = [];
      let previous = 0;
      let finished = false;
      const started = performance.now();
      const finish = result => {
        if (finished) return;
        finished = true;
        clearTimeout(fallback);
        resolve(result);
      };
      const fallback = setTimeout(() => finish({
        average: 0, low: 0, stability: 'No disponible'
      }), 4500);
      function frame(now) {
        if (finished) return;
        if (previous) frameTimes.push(now - previous);
        previous = now;
        if (now - started >= 4000) {
          const elapsed = now - started;
          const average = frameTimes.length * 1000 / elapsed;
          const sorted = frameTimes.slice().sort((a, b) => a - b);
          const p99Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99));
          const slowFrameMs = sorted[p99Index] || 0;
          const lowPercentile = slowFrameMs ? Math.min(average, 1000 / slowFrameMs) : 0;
          const stable = lowPercentile >= average * 0.75;
          finish({
            average: Math.round(average),
            low: Math.round(lowPercentile),
            stability: stable ? 'Estables' : 'Irregulares'
          });
        } else {
          requestAnimationFrame(frame);
        }
      }
      requestAnimationFrame(frame);
    });
  }
  function checkGraphics() {
    const canvas = document.createElement('canvas');
    let gl = null;
    let version = 0;
    try {
      gl = canvas.getContext('webgl2');
      if (gl) version = 2;
      else {
        gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
        if (gl) version = 1;
      }
      if (!gl) return {quality: 'No disponible', detail: 'WebGL no compatible', state: 'warning'};
      const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
      const maxRenderbuffer = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 0;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 3);
      let quality = 'Baja';
      if (version === 2 && maxTexture >= 8192 && maxRenderbuffer >= 8192 && pixelRatio >= 1.5) quality = 'Alta';
      else if (maxTexture >= 4096 && maxRenderbuffer >= 4096) quality = 'Media';
      const detail = 'WebGL ' + version + ' · textura máx. ' + maxTexture + ' px';
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return {quality, detail, state: 'ok'};
    } catch (_) {
      return {quality: 'No disponible', detail: 'No se pudieron leer las capacidades', state: 'warning'};
    }
  }
  async function runChecks() {
    const serverStarted = performance.now();
    statusTitle.textContent = 'Verificando servidor';
    statusMessage.textContent = 'Comprobando respuesta de My Support...';
    setResult('server', 'Comprobando...', 'checking');
    setResult('internet', 'En espera', 'pending');
    setResult('fps', 'En espera', 'pending');
    let serverOk = false;
    let internetOk = false;
    try {
      const result = await checkServer();
      serverOk = result.ok;
      setResult('server', serverOk ? 'Servidor disponible' : 'Servidor con problemas', serverOk ? 'ok' : 'error');
    } catch (_) {
      setResult('server', 'No se pudo contactar', 'error');
    }
    await wait(Math.max(0, 4000 - (performance.now() - serverStarted)));

    const internetStarted = performance.now();
    statusTitle.textContent = 'Conexión a internet';
    statusMessage.textContent = 'Midiendo latencia y estabilidad de la conexión...';
    setResult('internet', 'Comprobando...', 'checking');
    try {
      const latency = await checkInternet();
      internetOk = true;
      const quality = latency < 150 ? 'Estable' : latency < 400 ? 'Media' : 'Lenta';
      setResult('internet', quality + ' · ' + latency + ' ms', 'ok');
    } catch (_) {
      setResult('internet', 'Sin respuesta de red', 'error');
    }
    await wait(Math.max(0, 4000 - (performance.now() - internetStarted)));

    statusTitle.textContent = 'Verificación de FPS';
    statusMessage.textContent = 'Midiendo los fotogramas de la página...';
    setResult('fps', 'Comprobando...', 'checking');
    const fps = await checkFPS();
    setResult('fps', fps.average + ' FPS · 1% bajo ' + fps.low + ' · ' + fps.stability, fps.average >= 30 && fps.low >= 24 ? 'ok' : 'warning');

    statusTitle.textContent = 'Calidad de gráficos';
    statusMessage.textContent = 'Consultando las capacidades gráficas del navegador...';
    setResult('graphics', 'Analizando...', 'checking');
    const graphics = checkGraphics();
    setResult('graphics', graphics.quality + ' · ' + graphics.detail, graphics.state);

    if (!serverOk || !internetOk) {
      statusTitle.textContent = 'No se pudo completar';
      statusMessage.textContent = 'Revisa tu conexión e inténtalo de nuevo.';
      checkbox.disabled = false;
      checkbox.checked = false;
      return;
    }
    statusTitle.textContent = 'Verificación completada';
    statusMessage.textContent = 'Comprobaciones terminadas. Acceso autorizado.';
    gate.classList.add('security-complete');
    await wait(3000);
    hideGate();
  }

  const awayAtLoad = readNumber(awayKey);
  if (awayAtLoad && Date.now() - awayAtLoad > awayLimit) {
    removeKey(verifiedKey);
    removeKey(awayKey);
  }
  verified = Boolean(readNumber(verifiedKey));
  gate.hidden = verified;

  checkbox.addEventListener('change', () => {
    if (!checkbox.checked || verified) return;
    checkbox.disabled = true;
    progress.hidden = false;
    runChecks().catch(() => {
      statusTitle.textContent = 'Error de verificación';
      statusMessage.textContent = 'No se pudieron completar las pruebas. Inténtalo otra vez.';
      checkbox.disabled = false;
      checkbox.checked = false;
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      writeNumber(awayKey, Date.now());
      return;
    }
    const awayAt = readNumber(awayKey);
    if (awayAt) {
      const awayFor = Date.now() - awayAt;
      removeKey(awayKey);
      if (awayFor > awayLimit) showGate();
    }
  });
  window.addEventListener('pagehide', () => writeNumber(awayKey, Date.now()));
  window.addEventListener('pageshow', () => {
    const awayAt = readNumber(awayKey);
    if (awayAt && Date.now() - awayAt > awayLimit) showGate();
    removeKey(awayKey);
  });
})();

// Sincronización segura con la API privada del bot My Support.
window.blexSyncModule = async function(module, config) {
  const guildId = window.__blexCurrentGuildId;
  if (!guildId) throw new Error('Selecciona un servidor antes de guardar.');
  let settings = config || {};
  if (module === 'welcome') settings = {welcomeChannel:config.join?.channelId||null,goodbyeChannel:config.leave?.channelId||null,welcomeText:config.join?.message||'',goodbyeText:config.leave?.message||''};
  if (module === 'moderation') {
    const convert = (v, kind) => ({threshold:Number(kind==='spam'?v?.messageLimit:v?.mentionLimit)||5,seconds:Number(v?.timeWindow)||5,action:({'Avisar':'advertir','Eliminar mensajes':'eliminar','Timeout':'timeout'}[v?.action]||v?.action||'advertir'),logChannelId:v?.logChannel||null,alertChannelId:v?.alertChannel||null});
    settings = {spam:convert(config.antispam,'spam'),mention:convert(config.antimention,'mention')};
  }
  if (module === 'economy') settings = {enabled:config.coins?.economyEnabled!==false,currencyName:config.coins?.currencyName||'Monedas',symbol:config.coins?.currencySymbol||'🪙',startingBalance:Number(config.coins?.initialBalance)||0,dailyReward:Number(config.rewards?.dailyReward)||0,weeklyReward:Number(config.rewards?.weeklyReward)||0,monthlyReward:Number(config.rewards?.monthlyReward)||0,bankEnabled:config.bank?.bankEnabled!==false,transferLimit:Number(config.payments?.paymentMax)||1000000};
  if (module === 'levels') settings = {enabled:config.xp?.xpEnabled!==false,xpEnabled:config.xp?.xpEnabled!==false,minXp:Number(config.xp?.xpMin)||15,maxXp:Number(config.xp?.xpMax)||25,cooldown:(Number(config.xp?.xpCooldown)||60)*1000,maxLevel:Number(config.levels?.xpMaxLevel)||100,announcementChannel:config.notifications?.levelUpChannel||null,messageTemplate:config.notifications?.levelUpMessage||undefined,excludedChannels:String(config.xp?.xpExcludedChannels||'').split(',').map(x=>x.trim()).filter(Boolean),excludedRoles:String(config.xp?.xpExcludedRoles||'').split(',').map(x=>x.trim()).filter(Boolean)};
  const response = await fetch('/api/dashboard-config', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify({guildId,module,settings}) });
  const result = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(result.error || 'No se pudo guardar en My Support.');
  return result;
};
window.blexLoadGuildConfig = async function() {
  const guildId = window.__blexCurrentGuildId;
  if (!guildId) throw new Error('Selecciona un servidor antes de cargar.');
  const response = await fetch('/api/dashboard-config?guildId='+encodeURIComponent(guildId), {credentials:'same-origin'});
  const result = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(result.error || 'No se pudo leer la configuración de My Support.');
  const c = result.modules || {};
  const put = (key,value) => localStorage.setItem(key,JSON.stringify(value));
  if (Array.isArray(result.giveawayItems)) put('blex-giveaways:'+guildId,result.giveawayItems);
  if (c.welcome) put('blex-welcome:'+guildId,{join:{channelId:c.welcome.welcomeChannel||'',message:c.welcome.welcomeText||''},leave:{channelId:c.welcome.goodbyeChannel||'',message:c.welcome.goodbyeText||''}});
  if (c.suggestions) put('blex-suggestions:'+guildId,{enabled:true,channelId:c.suggestions.channelId||''});
  else put('blex-suggestions:'+guildId,{enabled:false,channelId:''});
  if (c.moderation) {
    const convert = item => item ? {enabled:true,messageLimit:item.threshold,mentionLimit:item.threshold,timeWindow:item.seconds,action:item.action==='advertir'?'Avisar':item.action==='eliminar'?'Eliminar mensajes':'Timeout',logChannel:item.logChannelId||item.alertChannelId||''} : {enabled:false};
    put('blex-moderation:'+guildId,{antispam:convert(c.moderation.spam),antimention:convert(c.moderation.mention)});
  }
  if (c.economy) { const e=c.economy.config||c.economy; put('blex-economy-draft:'+guildId,{coins:{currencyName:e.currencyName,currencySymbol:e.symbol,initialBalance:e.startingBalance,economyEnabled:e.enabled},bank:{bankEnabled:e.bankEnabled},rewards:{dailyReward:e.dailyReward,weeklyReward:e.weeklyReward,monthlyReward:e.monthlyReward},payments:{paymentMax:e.transferLimit}}); }
  if (c.levels) put('blex-levels-draft:'+guildId,{xp:{xpEnabled:c.levels.xpEnabled,xpMin:c.levels.minXp,xpMax:c.levels.maxXp,xpCooldown:Math.round((c.levels.cooldown||60000)/1000),xpExcludedChannels:(c.levels.excludedChannels||[]).join(','),xpExcludedRoles:(c.levels.excludedRoles||[]).join(',')},levels:{xpMaxLevel:c.levels.maxLevel},notifications:{levelUpChannel:c.levels.announcementChannel||'',levelUpMessage:c.levels.messageTemplate||''}});
  return c;
};

const canvas = document.getElementById('rain');
const ctx = canvas && canvas.getContext('2d', { alpha: true });
if (canvas && ctx) {
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const compactDevice = window.innerWidth <= 760;
  const limitedDevice = (navigator.deviceMemory && navigator.deviceMemory <= 4) ||
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
    (connection && connection.saveData);
  const deviceProfile = window.__mySupportDeviceProfile || {tier: 'equilibrado'};
  const optimizeEffects = compactDevice || limitedDevice || reducedMotion || deviceProfile.tier !== 'alto';
  document.documentElement.classList.toggle('device-optimized', optimizeEffects);
  let drops = [], width = 0, height = 0, animationFrame = 0, lastFrame = 0;
  const spacing = deviceProfile.tier === 'básico' ? 42 : optimizeEffects ? 28 : 14;
  const frameInterval = optimizeEffects ? 1000 / 30 : 1000 / 45;
  function resizeRain() {
    const ratio = Math.min(window.devicePixelRatio || 1, deviceProfile.tier === 'básico' ? 1 : optimizeEffects ? 1.25 : 1.75);
    width = window.innerWidth; height = window.innerHeight;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drops = Array.from({ length: Math.ceil(width / spacing) }, () => Math.random() * -height);
  }
  function animateRain(now) {
    animationFrame = 0;
    if (document.hidden || reducedMotion) return;
    if (now - lastFrame < frameInterval) {
      animationFrame = requestAnimationFrame(animateRain);
      return;
    }
    lastFrame = now;
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = 1;
    for (let i = 0; i < drops.length; i++) {
      const y = drops[i], x = i * spacing;
      ctx.strokeStyle = i % 5 === 0 ? 'rgba(174, 35, 255, .38)' : 'rgba(0, 195, 255, .34)';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y + (optimizeEffects ? 11 : 15)); ctx.stroke();
      drops[i] += optimizeEffects ? 3 : 4.5;
      if (y > height + 18) drops[i] = -18;
    }
    animationFrame = requestAnimationFrame(animateRain);
  }
  function startRain() {
    if (!reducedMotion && deviceProfile.tier !== 'básico' && !document.hidden && !animationFrame) animationFrame = requestAnimationFrame(animateRain);
  }
  function stopRain() {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
  }
  window.addEventListener('resize', resizeRain, { passive: true });
  document.addEventListener('visibilitychange', () => document.hidden ? stopRain() : startRain());
  resizeRain();
  if (!reducedMotion) startRain();
}

// Notificaciones globales con apariencia de notificación móvil para todos los módulos.
window.blexNotify = function(title='Cambio guardado', message='Los cambios se guardaron correctamente.', type='success') {
  if (!document.body) return;
  let stack = document.getElementById('blex-toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'blex-toast-stack';
    stack.className = 'blex-toast-stack';
    stack.setAttribute('aria-live', 'polite');
    stack.setAttribute('aria-relevant', 'additions');
    document.body.appendChild(stack);
  }
  const toast = document.createElement('article');
  toast.className = 'blex-toast blex-toast-' + (type === 'error' ? 'error' : 'success');
  const top = document.createElement('div');
  top.className = 'blex-toast-top';
  const app = document.createElement('div');
  app.className = 'blex-toast-app';
  const logo = document.createElement('img');
  logo.src = 'my-support-icon.png';
  logo.alt = '';
  const brand = document.createElement('strong');
  brand.textContent = 'My Support';
  const time = document.createElement('span');
  time.className = 'blex-toast-time';
  time.textContent = 'ahora';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'blex-toast-close';
  close.setAttribute('aria-label', 'Cerrar notificación');
  close.textContent = '×';
  app.append(logo, brand);
  top.append(app, time, close);
  const heading = document.createElement('strong');
  heading.className = 'blex-toast-title';
  heading.textContent = title;
  const detail = document.createElement('p');
  detail.className = 'blex-toast-message';
  detail.textContent = message;
  const status = document.createElement('span');
  status.className = 'blex-toast-status';
  status.textContent = type === 'error' ? 'No se pudo completar' : 'Guardado correctamente';
  toast.append(top, heading, detail, status);
  stack.appendChild(toast);
  const dismiss = () => {
    if (!toast.isConnected || toast.classList.contains('blex-toast-leaving')) return;
    toast.classList.add('blex-toast-leaving');
    setTimeout(() => toast.remove(), 240);
  };
  close.addEventListener('click', dismiss);
  setTimeout(dismiss, 3600);
};



// Selector de idioma disponible desde la pantalla de bienvenida, antes de iniciar sesión.
(() => {
  const select = document.getElementById('welcome-language-select');
  if (!select) return;
  const copy = {
    es: ['🌐 Idioma','¡Bienvenido a My Support!','Tu asistente inteligente para ayudarte dentro de Discord. Explora el servidor o accede al panel web desde los botones de abajo.','Servidor','Panel web'],
    en: ['🌐 Language','Welcome to My Support!','Your smart assistant to help you inside Discord. Explore the server or access the web dashboard using the buttons below.','Support server','Web dashboard'],
    pt: ['🌐 Idioma','Boas-vindas ao My Support!','Seu assistente inteligente para ajudar você no Discord. Explore o servidor ou acesse o painel web pelos botões abaixo.','Servidor','Painel web'],
    fr: ['🌐 Langue','Bienvenue sur My Support !','Votre assistant intelligent pour vous aider sur Discord. Explorez le serveur ou accédez au tableau de bord avec les boutons ci-dessous.','Serveur','Tableau de bord'],
    de: ['🌐 Sprache','Willkommen bei My Support!','Dein intelligenter Assistent für Discord. Besuche den Server oder öffne über die Schaltflächen das Web-Dashboard.','Server','Web-Dashboard'],
    it: ['🌐 Lingua','Benvenuto su My Support!','Il tuo assistente intelligente per aiutarti su Discord. Esplora il server o accedi alla dashboard web dai pulsanti qui sotto.','Server','Dashboard web'],
    ja: ['🌐 言語','My Supportへようこそ！','Discordであなたをサポートするスマートアシスタントです。サーバーを確認するか、下のボタンからウェブダッシュボードにアクセスしてください。','サーバー','ウェブダッシュボード'],
    ko: ['🌐 언어','My Support에 오신 것을 환영합니다!','Discord에서 도움을 주는 스마트 어시스턴트입니다. 서버를 둘러보거나 아래 버튼으로 웹 대시보드에 접속하세요.','서버','웹 대시보드'],
    zh: ['🌐 语言','欢迎使用 My Support！','这是帮助你使用 Discord 的智能助手。你可以访问服务器，或通过下方按钮打开网页控制面板。','服务器','网页面板'],
    ar: ['🌐 اللغة','مرحبًا بك في My Support!','مساعدك الذكي لمساعدتك داخل Discord. استكشف الخادم أو افتح لوحة الويب باستخدام الأزرار أدناه.','الخادم','لوحة الويب'],

    nl: ['🌐 Taal','Welkom bij My Support!','Je slimme assistent voor hulp binnen Discord. Ontdek de server of open het webdashboard met de knoppen hieronder.','Server','Webdashboard'],
    ru: ['🌐 Язык','Добро пожаловать в My Support!','Умный помощник для Discord. Посетите сервер или откройте веб-панель с помощью кнопок ниже.','Сервер','Веб-панель'],
    tr: ['🌐 Dil','My Support’ya hoş geldiniz!','Discord içinde size yardımcı olan akıllı asistanınız. Sunucuyu keşfedin veya aşağıdaki düğmelerle web panelini açın.','Sunucu','Web paneli'],
    pl: ['🌐 Język','Witamy w My Support!','Twój inteligentny asystent Discord. Odwiedź serwer lub otwórz panel internetowy za pomocą przycisków poniżej.','Serwer','Panel WWW'],
    uk: ['🌐 Мова','Ласкаво просимо до My Support!','Ваш розумний помічник у Discord. Відвідайте сервер або відкрийте вебпанель кнопками нижче.','Сервер','Вебпанель'],
    hi: ['🌐 भाषा','My Support में आपका स्वागत है!','Discord में आपकी मदद करने वाला स्मार्ट सहायक। सर्वर देखें या नीचे दिए गए बटनों से वेब डैशबोर्ड खोलें।','सर्वर','वेब डैशबोर्ड'],
    id: ['🌐 Bahasa','Selamat datang di My Support!','Asisten pintar untuk membantu Anda di Discord. Jelajahi server atau buka dashboard web melalui tombol di bawah.','Server','Dashboard web'],
    vi: ['🌐 Ngôn ngữ','Chào mừng đến với My Support!','Trợ lý thông minh giúp bạn trên Discord. Khám phá máy chủ hoặc mở bảng điều khiển web bằng các nút bên dưới.','Máy chủ','Bảng điều khiển web'],
    th: ['🌐 ภาษา','ยินดีต้อนรับสู่ My Support!','ผู้ช่วยอัจฉริยะสำหรับ Discord สำรวจเซิร์ฟเวอร์หรือเปิดแดชบอร์ดเว็บด้วยปุ่มด้านล่าง','เซิร์ฟเวอร์','แดชบอร์ดเว็บ'],
    sv: ['🌐 Språk','Välkommen till My Support!','Din smarta assistent för Discord. Besök servern eller öppna webbpanelen med knapparna nedan.','Server','Webbpanel'],
    da: ['🌐 Sprog','Velkommen til My Support!','Din smarte assistent til Discord. Besøg serveren eller åbn webdashboardet med knapperne nedenfor.','Server','Webdashboard'],
    no: ['🌐 Språk','Velkommen til My Support!','Din smarte assistent for Discord. Besøk serveren eller åpne webpanelet med knappene nedenfor.','Server','Webpanel'],
    el: ['🌐 Γλώσσα','Καλώς ήρθατε στο My Support!','Ο έξυπνος βοηθός σας για το Discord. Επισκεφθείτε τον διακομιστή ή ανοίξτε τον πίνακα web από τα παρακάτω κουμπιά.','Διακομιστής','Πίνακας web'],
    fi: ["🌐 Kieli","Tervetuloa My Support:han!","Älykäs Discord-avustajasi. Tutustu palvelimeen tai avaa verkkohallintapaneeli alla olevilla painikkeilla.","Palvelin","Verkkopaneeli"],
    ro: ["🌐 Limbă","Bun venit la My Support!","Asistentul tău inteligent pentru Discord. Explorează serverul sau deschide panoul web folosind butoanele de mai jos.","Server","Panou web"],
    hu: ["🌐 Nyelv","Üdvözlünk a My Support-ban!","Intelligens Discord-segéded. Fedezd fel a szervert, vagy nyisd meg a webes vezérlőpultot az alábbi gombokkal.","Szerver","Webes vezérlőpult"],
    cs: ["🌐 Jazyk","Vítejte v My Support!","Váš chytrý asistent pro Discord. Prozkoumejte server nebo otevřete webový panel pomocí tlačítek níže.","Server","Webový panel"],
    he: ["🌐 שפה","ברוכים הבאים ל‑My Support!","העוזר החכם שלכם ל‑Discord. גלו את השרת או פתחו את לוח הבקרה באמצעות הכפתורים למטה.","שרת","לוח בקרה"],
    bn: ["🌐 ভাষা","My Support-তে স্বাগতম!","Discord-এ সাহায্যের জন্য আপনার স্মার্ট সহকারী। সার্ভার ঘুরে দেখুন অথবা নিচের বোতাম দিয়ে ওয়েব ড্যাশবোর্ড খুলুন।","সার্ভার","ওয়েব ড্যাশবোর্ড"],
    ms: ["🌐 Bahasa","Selamat datang ke My Support!","Pembantu pintar anda untuk Discord. Terokai pelayan atau buka papan pemuka web menggunakan butang di bawah.","Pelayan","Papan pemuka web"],
    fil: ["🌐 Wika","Maligayang pagdating sa My Support!","Ang matalinong assistant mo para sa Discord. Bisitahin ang server o buksan ang web dashboard gamit ang mga button sa ibaba.","Server","Web dashboard"],
    fa: ["🌐 زبان","به My Support خوش آمدید!","دستیار هوشمند شما برای Discord. سرور را ببینید یا با دکمه‌های زیر داشبورد وب را باز کنید.","سرور","داشبورد وب"],
    sw: ["🌐 Lugha","Karibu kwenye My Support!","Msaidizi wako mahiri wa Discord. Tembelea seva au fungua dashibodi ya wavuti kwa kutumia vitufe vilivyo hapa chini.","Seva","Dashibodi ya wavuti"]
  };
  const nodes = {
    label: document.getElementById('welcome-language-label'),
    title: document.getElementById('welcome-title'),
    description: document.querySelector('.embed[aria-labelledby="welcome-title"] p'),
    server: document.querySelector('.button-server'),
    panel: document.getElementById('panel-button')
  };
  function apply(lang) {
    const t = copy[lang] || copy.es;
    nodes.label.textContent = t[0];
    nodes.title.textContent = t[1];
    nodes.description.textContent = t[2];
    nodes.server.lastChild.textContent = t[3];
    nodes.panel.lastChild.textContent = t[4];
    document.documentElement.lang = lang;
    select.value = lang;
    try { localStorage.setItem('blex-dashboard-language', lang); } catch (_) {}
  }
  let saved = 'es';
  try { saved = localStorage.getItem('blex-dashboard-language') || 'es'; } catch (_) {}
  apply(saved);
  select.addEventListener('change', () => apply(select.value));
})();

// Abre una pantalla de carga de 10 segundos al pulsar Panel web.
const panelButton = document.getElementById('panel-button');
const loadingScreen = document.getElementById('loading-screen');
const progressFill = document.getElementById('progress-fill');
const loadingTime = document.getElementById('loading-time');
const loadingTitle = document.getElementById('loading-title');
const loadingMessage = document.getElementById('loading-message');
const returnButton = document.getElementById('return-button');
let loadingInterval = null;


const publicFooterPanel = document.getElementById('public-footer-panel');
if (publicFooterPanel) {
  publicFooterPanel.addEventListener('click', event => {
    event.preventDefault();
    panelButton.click();
  });
}

panelButton.addEventListener('click', () => {
  let remaining = 10;
  clearInterval(loadingInterval);
  progressFill.style.width = '0%';
  loadingTitle.textContent = 'Preparando el panel web';
  loadingMessage.textContent = 'Estamos iniciando todo. Esto puede tardar un momento.';
  loadingTime.textContent = '10 segundos restantes';
  returnButton.hidden = true;
  loadingScreen.classList.add('is-visible');
  loadingScreen.setAttribute('aria-hidden', 'false');

  loadingInterval = setInterval(() => {
    remaining -= 1;
    progressFill.style.width = `${((10 - remaining) / 10) * 100}%`;
    loadingTime.textContent = `${remaining} ${remaining === 1 ? 'segundo restante' : 'segundos restantes'}`;
    if (remaining <= 0) {
      clearInterval(loadingInterval);
      loadingTitle.textContent = 'Conectando con Discord';
      loadingMessage.textContent = 'La carga terminó. Te estamos redirigiendo al inicio de sesión de Discord.';
      loadingTime.textContent = 'Redirigiendo…';
      window.location.assign('/api/auth/login');
    }
  }, 1000);
});

returnButton.addEventListener('click', () => {
  clearInterval(loadingInterval);
  loadingScreen.classList.remove('is-visible');
  loadingScreen.setAttribute('aria-hidden', 'true');
});


// Si la sesión de Discord ya existe, mostrar el panel en construcción.
(async function checkDiscordSession() {
  const accountView = document.getElementById('account-view');
  const welcome = document.querySelector('.welcome');
  const publicFeatures = document.querySelector('.public-features');
  const avatarButton = document.getElementById('account-avatar-button');
  const avatar = document.getElementById('account-avatar');
  const accountMenu = document.getElementById('account-menu');
  const accountName = document.getElementById('account-name');
  const logoutButton = document.getElementById('logout-button');
  const sidebarToggle = document.getElementById('sidebar-toggle');
  const sidebar = document.getElementById('dashboard-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const dashboard = document.querySelector('.dashboard-content');
  const serversContent = document.getElementById('servers-content');
  const serversGrid = document.getElementById('servers-grid');
  const serversNote = document.getElementById('servers-note');
  const adminView = document.getElementById('server-admin-view');
  const navHome = document.getElementById('nav-home');
  const navServers = document.getElementById('nav-servers');
  const navSupport = document.getElementById('nav-support');
  const navTickets = document.getElementById('nav-tickets');
  const allTicketsContent = document.getElementById('all-tickets-content');
  const allTicketsList = document.getElementById('all-tickets-list');
  const ticketsTotal = document.getElementById('tickets-total');
  const navStaff = document.getElementById('nav-staff');
  const navMiniGame = document.getElementById('nav-minigame');
  const miniGameContent = document.getElementById('minigame-content');
  const navNitro = document.getElementById('nav-nitro');
  const nitroContent = document.getElementById('nitro-content');
  const staffContent = document.getElementById('staff-content');
  const staffGrid = document.getElementById('staff-grid');
  const supportContent = document.getElementById('support-content');

  // Idioma del dashboard: preferencia guardada en este navegador.
  const languageSelect = document.getElementById('language-select');
  const languageText = {
    es: {
      'language-title':'Idioma de la página','language-description':'Elige el idioma de My Support Dashboard.',
      'Inicio':'Inicio','Servidores':'Servidores','Web Soporte':'Web Soporte','Staff':'Staff','Mini juegos':'Mini juegos',
      'Estadísticas del bot':'Estadísticas del bot','Información general y estado del servicio.':'Información general y estado del servicio.',
      'DATOS DE MUESTRA':'DATOS DE MUESTRA','Estado del bot':'Estado del bot','Online':'Online','Estado ilustrativo':'Estado ilustrativo',
      'Miembros actuales':'Miembros actuales','En todos los servidores':'En todos los servidores','Servidores conectados':'Servidores conectados',
      'Tiempo activo':'Tiempo activo','Disponibilidad de muestra':'Disponibilidad de muestra','Información del bot':'Información del bot',
      'Detalles generales de My Support':'Detalles generales de My Support','Nombre':'Nombre','Plataforma':'Plataforma',
      'Cerrar sesión':'Cerrar sesión','Idioma de la página':'Idioma de la página'
    },
    en: {
      'language-title':'Page language','language-description':'Choose the language for My Support Dashboard.',
      'Inicio':'Home','Servidores':'Servers','Web Soporte':'Web Support','Staff':'Staff','Mini juegos':'Mini Games',
      'Estadísticas del bot':'Bot statistics','Información general y estado del servicio.':'General information and service status.',
      'DATOS DE MUESTRA':'SAMPLE DATA','Estado del bot':'Bot status','Online':'Online','Estado ilustrativo':'Illustrative status',
      'Miembros actuales':'Current members','En todos los servidores':'Across all servers','Servidores conectados':'Connected servers',
      'Tiempo activo':'Uptime','Disponibilidad de muestra':'Sample availability','Información del bot':'Bot information',
      'Detalles generales de My Support':'General My Support details','Nombre':'Name','Plataforma':'Platform',
      'Cerrar sesión':'Log out'
    },
    pt: {
      'language-title':'Idioma da página','language-description':'Escolha o idioma do My Support Dashboard.',
      'Inicio':'Início','Servidores':'Servidores','Web Soporte':'Suporte Web','Staff':'Equipe','Mini juegos':'Minijogos',
      'Estadísticas del bot':'Estatísticas do bot','Información general y estado del servicio.':'Informações gerais e status do serviço.',
      'DATOS DE MUESTRA':'DADOS DE EXEMPLO','Estado del bot':'Status do bot','Online':'Online','Estado ilustrativo':'Status ilustrativo',
      'Miembros actuales':'Membros atuais','En todos los servidores':'Em todos os servidores','Servidores conectados':'Servidores conectados',
      'Tiempo activo':'Disponibilidade','Disponibilidad de muestra':'Disponibilidade ilustrativa','Información del bot':'Informações do bot',
      'Detalles generales de My Support':'Detalhes gerais do My Support','Nombre':'Nome','Plataforma':'Plataforma',
      'Cerrar sesión':'Sair'
    },
    fr: {
      'language-title':'Langue de la page','language-description':'Choisissez la langue du tableau de bord My Support.',
      'Inicio':'Accueil','Servidores':'Serveurs','Web Soporte':'Assistance web','Staff':'Équipe','Mini juegos':'Mini-jeux',
      'Estadísticas del bot':'Statistiques du bot','Información general y estado del servicio.':'Informations générales et état du service.',
      'DATOS DE MUESTRA':'DONNÉES DE DÉMONSTRATION','Estado del bot':'État du bot','Online':'En ligne','Estado ilustrativo':'État indicatif',
      'Miembros actuales':'Membres actuels','En todos los servidores':'Sur tous les serveurs','Servidores conectados':'Serveurs connectés',
      'Tiempo activo':'Disponibilité','Disponibilidad de muestra':'Disponibilité indicative','Información del bot':'Informations sur le bot',
      'Detalles generales de My Support':'Informations générales sur My Support','Nombre':'Nom','Plataforma':'Plateforme','Cerrar sesión':'Déconnexion'
    },
    de: {
      'language-title':'Seitensprache','language-description':'Wähle die Sprache des My Support Dashboards.',
      'Inicio':'Startseite','Servidores':'Server','Web Soporte':'Web-Support','Staff':'Team','Mini juegos':'Minispiele',
      'Estadísticas del bot':'Bot-Statistiken','Información general y estado del servicio.':'Allgemeine Informationen und Dienststatus.',
      'DATOS DE MUESTRA':'BEISPIELDATEN','Estado del bot':'Bot-Status','Online':'Online','Estado ilustrativo':'Beispielstatus',
      'Miembros actuales':'Aktuelle Mitglieder','En todos los servidores':'Auf allen Servern','Servidores conectados':'Verbundene Server',
      'Tiempo activo':'Betriebszeit','Disponibilidad de muestra':'Beispielverfügbarkeit','Información del bot':'Bot-Informationen',
      'Detalles generales de My Support':'Allgemeine My Support-Details','Nombre':'Name','Plataforma':'Plattform','Cerrar sesión':'Abmelden'
    },
    it: {
      'language-title':'Lingua della pagina','language-description':'Scegli la lingua della dashboard My Support.',
      'Inicio':'Home','Servidores':'Server','Web Soporte':'Supporto web','Staff':'Staff','Mini juegos':'Minigiochi',
      'Estadísticas del bot':'Statistiche del bot','Información general y estado del servicio.':'Informazioni generali e stato del servizio.',
      'DATOS DE MUESTRA':'DATI DIMOSTRATIVI','Estado del bot':'Stato del bot','Online':'Online','Estado ilustrativo':'Stato dimostrativo',
      'Miembros actuales':'Membri attuali','En todos los servidores':'Su tutti i server','Servidores conectados':'Server connessi',
      'Tiempo activo':'Tempo di attività','Disponibilidad de muestra':'Disponibilità dimostrativa','Información del bot':'Informazioni sul bot',
      'Detalles generales de My Support':'Dettagli generali di My Support','Nombre':'Nome','Plataforma':'Piattaforma','Cerrar sesión':'Esci'
    },
    ja: {
      'language-title':'ページの言語','language-description':'My Supportダッシュボードの言語を選択してください。',
      'Inicio':'ホーム','Servidores':'サーバー','Web Soporte':'ウェブサポート','Staff':'スタッフ','Mini juegos':'ミニゲーム',
      'Estadísticas del bot':'ボットの統計','Información general y estado del servicio.':'サービスの概要と状態。',
      'DATOS DE MUESTRA':'サンプルデータ','Estado del bot':'ボットの状態','Online':'オンライン','Estado ilustrativo':'参考ステータス',
      'Miembros actuales':'現在のメンバー','En todos los servidores':'全サーバー合計','Servidores conectados':'接続中のサーバー',
      'Tiempo activo':'稼働時間','Disponibilidad de muestra':'参考稼働率','Información del bot':'ボット情報',
      'Detalles generales de My Support':'My Supportの基本情報','Nombre':'名前','Plataforma':'プラットフォーム','Cerrar sesión':'ログアウト'
    },
    ko: {
      'language-title':'페이지 언어','language-description':'My Support 대시보드의 언어를 선택하세요.',
      'Inicio':'홈','Servidores':'서버','Web Soporte':'웹 지원','Staff':'팀','Mini juegos':'미니 게임',
      'Estadísticas del bot':'봇 통계','Información general y estado del servicio.':'서비스 일반 정보 및 상태.',
      'DATOS DE MUESTRA':'샘플 데이터','Estado del bot':'봇 상태','Online':'온라인','Estado ilustrativo':'예시 상태',
      'Miembros actuales':'현재 멤버','En todos los servidores':'전체 서버','Servidores conectados':'연결된 서버',
      'Tiempo activo':'가동 시간','Disponibilidad de muestra':'예시 가용성','Información del bot':'봇 정보',
      'Detalles generales de My Support':'My Support 일반 정보','Nombre':'이름','Plataforma':'플랫폼','Cerrar sesión':'로그아웃'
    },
    zh: {
      'language-title':'页面语言','language-description':'选择 My Support 控制面板的语言。',
      'Inicio':'首页','Servidores':'服务器','Web Soporte':'网页支持','Staff':'团队','Mini juegos':'小游戏',
      'Estadísticas del bot':'机器人统计','Información general y estado del servicio.':'服务概况和状态。',
      'DATOS DE MUESTRA':'示例数据','Estado del bot':'机器人状态','Online':'在线','Estado ilustrativo':'示例状态',
      'Miembros actuales':'当前成员','En todos los servidores':'所有服务器','Servidores conectados':'已连接服务器',
      'Tiempo activo':'运行时间','Disponibilidad de muestra':'示例可用性','Información del bot':'机器人信息',
      'Detalles generales de My Support':'My Support 基本信息','Nombre':'名称','Plataforma':'平台','Cerrar sesión':'退出登录'
    },
    ar: {
      'language-title':'لغة الصفحة','language-description':'اختر لغة لوحة تحكم My Support.',
      'Inicio':'الرئيسية','Servidores':'الخوادم','Web Soporte':'الدعم عبر الويب','Staff':'الفريق','Mini juegos':'ألعاب صغيرة',
      'Estadísticas del bot':'إحصائيات البوت','Información general y estado del servicio.':'معلومات عامة وحالة الخدمة.',
      'DATOS DE MUESTRA':'بيانات تجريبية','Estado del bot':'حالة البوت','Online':'متصل','Estado ilustrativo':'حالة توضيحية',
      'Miembros actuales':'الأعضاء الحاليون','En todos los servidores':'في جميع الخوادم','Servidores conectados':'الخوادم المتصلة',
      'Tiempo activo':'مدة التشغيل','Disponibilidad de muestra':'توفر تجريبي','Información del bot':'معلومات البوت',
      'Detalles generales de My Support':'تفاصيل My Support العامة','Nombre':'الاسم','Plataforma':'المنصة','Cerrar sesión':'تسجيل الخروج'
    }
  };

  const extraLanguageText = {
    fi: {"language-title":"Sivun kieli","language-description":"Valitse My Support Dashboardin kieli.","Inicio":"Etusivu","Servidores":"Palvelimet","Web Soporte":"Verkkotuki","Staff":"Tiimi","Mini juegos":"Minipelit","Estadísticas del bot":"Botin tilastot","Información general y estado del servicio.":"Yleiset tiedot ja palvelun tila.","DATOS DE MUESTRA":"ESIMERKKITIEDOT","Estado del bot":"Botin tila","Online":"Paikalla","Estado ilustrativo":"Esimerkkitila","Miembros actuales":"Nykyiset jäsenet","En todos los servidores":"Kaikilla palvelimilla","Servidores conectados":"Yhdistetyt palvelimet","Tiempo activo":"Käyntiaika","Disponibilidad de muestra":"Esimerkkisaatavuus","Información del bot":"Botin tiedot","Detalles generales de My Support":"My Support:n yleistiedot","Nombre":"Nimi","Plataforma":"Alusta","Cerrar sesión":"Kirjaudu ulos","Idioma de la página":"Sivun kieli"},
    ro: {"language-title":"Limba paginii","language-description":"Alege limba tabloului My Support.","Inicio":"Acasă","Servidores":"Servere","Web Soporte":"Asistență web","Staff":"Echipă","Mini juegos":"Mini-jocuri","Estadísticas del bot":"Statistici bot","Información general y estado del servicio.":"Informații generale și starea serviciului.","DATOS DE MUESTRA":"DATE DEMONSTRATIVE","Estado del bot":"Starea botului","Online":"Online","Estado ilustrativo":"Stare demonstrativă","Miembros actuales":"Membri actuali","En todos los servidores":"Pe toate serverele","Servidores conectados":"Servere conectate","Tiempo activo":"Timp de funcționare","Disponibilidad de muestra":"Disponibilitate demonstrativă","Información del bot":"Informații bot","Detalles generales de My Support":"Detalii generale My Support","Nombre":"Nume","Plataforma":"Platformă","Cerrar sesión":"Deconectare","Idioma de la página":"Limba paginii"},
    hu: {"language-title":"Oldal nyelve","language-description":"Válaszd ki a My Support vezérlőpult nyelvét.","Inicio":"Kezdőlap","Servidores":"Szerverek","Web Soporte":"Webes támogatás","Staff":"Csapat","Mini juegos":"Minijátékok","Estadísticas del bot":"Botstatisztikák","Información general y estado del servicio.":"Általános információk és szolgáltatásállapot.","DATOS DE MUESTRA":"MINTAADATOK","Estado del bot":"Bot állapota","Online":"Online","Estado ilustrativo":"Példaállapot","Miembros actuales":"Jelenlegi tagok","En todos los servidores":"Minden szerveren","Servidores conectados":"Csatlakoztatott szerverek","Tiempo activo":"Üzemidő","Disponibilidad de muestra":"Példaelérhetőség","Información del bot":"Botinformáció","Detalles generales de My Support":"My Support általános adatai","Nombre":"Név","Plataforma":"Platform","Cerrar sesión":"Kijelentkezés","Idioma de la página":"Oldal nyelve"},
    cs: {"language-title":"Jazyk stránky","language-description":"Vyberte jazyk panelu My Support.","Inicio":"Domů","Servidores":"Servery","Web Soporte":"Webová podpora","Staff":"Tým","Mini juegos":"Min hry","Estadísticas del bot":"Statistiky bota","Información general y estado del servicio.":"Obecné informace a stav služby.","DATOS DE MUESTRA":"UKÁZKOVÁ DATA","Estado del bot":"Stav bota","Online":"Online","Estado ilustrativo":"Ukázkový stav","Miembros actuales":"Aktuální členové","En todos los servidores":"Na všech serverech","Servidores conectados":"Připojené servery","Tiempo activo":"Doba provozu","Disponibilidad de muestra":"Ukázková dostupnost","Información del bot":"Informace o botovi","Detalles generales de My Support":"Obecné informace o My Support","Nombre":"Název","Plataforma":"Platforma","Cerrar sesión":"Odhlásit se","Idioma de la página":"Jazyk stránky"},
    he: {"language-title":"שפת העמוד","language-description":"בחרו את שפת לוח הבקרה של My Support.","Inicio":"ראשי","Servidores":"שרתים","Web Soporte":"תמיכה באתר","Staff":"צוות","Mini juegos":"משחקים קטנים","Estadísticas del bot":"סטטיסטיקות הבוט","Información general y estado del servicio.":"מידע כללי ומצב השירות.","DATOS DE MUESTRA":"נתוני דוגמה","Estado del bot":"מצב הבוט","Online":"מקוון","Estado ilustrativo":"מצב להמחשה","Miembros actuales":"חברים נוכחיים","En todos los servidores":"בכל השרתים","Servidores conectados":"שרתים מחוברים","Tiempo activo":"זמן פעילות","Disponibilidad de muestra":"זמינות לדוגמה","Información del bot":"מידע על הבוט","Detalles generales de My Support":"פרטים כלליים על My Support","Nombre":"שם","Plataforma":"פלטפורמה","Cerrar sesión":"התנתקות","Idioma de la página":"שפת העמוד"},
    bn: {"language-title":"পৃষ্ঠার ভাষা","language-description":"My Support ড্যাশবোর্ডের ভাষা বেছে নিন।","Inicio":"হোম","Servidores":"সার্ভার","Web Soporte":"ওয়েব সহায়তা","Staff":"টিম","Mini juegos":"মিনি গেম","Estadísticas del bot":"বট পরিসংখ্যান","Información general y estado del servicio.":"সাধারণ তথ্য ও পরিষেবার অবস্থা।","DATOS DE MUESTRA":"নমুনা তথ্য","Estado del bot":"বটের অবস্থা","Online":"অনলাইন","Estado ilustrativo":"নমুনা অবস্থা","Miembros actuales":"বর্তমান সদস্য","En todos los servidores":"সব সার্ভারে","Servidores conectados":"সংযুক্ত সার্ভার","Tiempo activo":"চালু থাকার সময়","Disponibilidad de muestra":"নমুনা প্রাপ্যতা","Información del bot":"বটের তথ্য","Detalles generales de My Support":"My Support-এর সাধারণ বিবরণ","Nombre":"নাম","Plataforma":"প্ল্যাটফর্ম","Cerrar sesión":"লগ আউট","Idioma de la página":"পৃষ্ঠার ভাষা"},
    ms: {"language-title":"Bahasa halaman","language-description":"Pilih bahasa Dashboard My Support.","Inicio":"Laman utama","Servidores":"Pelayan","Web Soporte":"Sokongan web","Staff":"Pasukan","Mini juegos":"Permainan mini","Estadísticas del bot":"Statistik bot","Información general y estado del servicio.":"Maklumat umum dan status perkhidmatan.","DATOS DE MUESTRA":"DATA CONTOH","Estado del bot":"Status bot","Online":"Dalam talian","Estado ilustrativo":"Status contoh","Miembros actuales":"Ahli semasa","En todos los servidores":"Di semua pelayan","Servidores conectados":"Pelayan disambungkan","Tiempo activo":"Masa aktif","Disponibilidad de muestra":"Ketersediaan contoh","Información del bot":"Maklumat bot","Detalles generales de My Support":"Butiran umum My Support","Nombre":"Nama","Plataforma":"Platform","Cerrar sesión":"Log keluar","Idioma de la página":"Bahasa halaman"},
    fil: {"language-title":"Wika ng pahina","language-description":"Piliin ang wika ng My Support Dashboard.","Inicio":"Home","Servidores":"Mga server","Web Soporte":"Suporta sa web","Staff":"Staff","Mini juegos":"Mini games","Estadísticas del bot":"Estadistika ng bot","Información general y estado del servicio.":"Pangkalahatang impormasyon at estado ng serbisyo.","DATOS DE MUESTRA":"SAMPLE DATA","Estado del bot":"Estado ng bot","Online":"Online","Estado ilustrativo":"Halimbawang estado","Miembros actuales":"Kasalukuyang miyembro","En todos los servidores":"Sa lahat ng server","Servidores conectados":"Mga nakakonektang server","Tiempo activo":"Uptime","Disponibilidad de muestra":"Halimbawang availability","Información del bot":"Impormasyon ng bot","Detalles generales de My Support":"Pangkalahatang detalye ng My Support","Nombre":"Pangalan","Plataforma":"Platform","Cerrar sesión":"Mag-log out","Idioma de la página":"Wika ng pahina"},
    fa: {"language-title":"زبان صفحه","language-description":"زبان داشبورد My Support را انتخاب کنید.","Inicio":"خانه","Servidores":"سرورها","Web Soporte":"پشتیبانی وب","Staff":"تیم","Mini juegos":"بازی‌های کوچک","Estadísticas del bot":"آمار ربات","Información general y estado del servicio.":"اطلاعات کلی و وضعیت سرویس.","DATOS DE MUESTRA":"داده‌های نمونه","Estado del bot":"وضعیت ربات","Online":"آنلاین","Estado ilustrativo":"وضعیت نمایشی","Miembros actuales":"اعضای فعلی","En todos los servidores":"در همه سرورها","Servidores conectados":"سرورهای متصل","Tiempo activo":"مدت فعالیت","Disponibilidad de muestra":"دسترس‌پذیری نمونه","Información del bot":"اطلاعات ربات","Detalles generales de My Support":"جزئیات کلی My Support","Nombre":"نام","Plataforma":"پلتفرم","Cerrar sesión":"خروج","Idioma de la página":"زبان صفحه"},
    sw: {"language-title":"Lugha ya ukurasa","language-description":"Chagua lugha ya Dashibodi ya My Support.","Inicio":"Mwanzo","Servidores":"Seva","Web Soporte":"Usaidizi wa wavuti","Staff":"Timu","Mini juegos":"Michezo midogo","Estadísticas del bot":"Takwimu za roboti","Información general y estado del servicio.":"Taarifa za jumla na hali ya huduma.","DATOS DE MUESTRA":"DATA ZA MFANO","Estado del bot":"Hali ya roboti","Online":"Mtandaoni","Estado ilustrativo":"Hali ya mfano","Miembros actuales":"Wanachama wa sasa","En todos los servidores":"Katika seva zote","Servidores conectados":"Seva zilizounganishwa","Tiempo activo":"Muda wa kufanya kazi","Disponibilidad de muestra":"Upatikanaji wa mfano","Información del bot":"Taarifa za roboti","Detalles generales de My Support":"Maelezo ya jumla ya My Support","Nombre":"Jina","Plataforma":"Jukwaa","Cerrar sesión":"Ondoka","Idioma de la página":"Lugha ya ukurasa"}
  };
  Object.assign(languageText, extraLanguageText);

  const translatableSelectors = [
    '.sidebar-link span','.dashboard-heading h1','.dashboard-subtitle','.sample-badge',
    '.stat-top span:first-child','.stat-card small','.bot-info-heading h2','.bot-info-heading p',
    '.bot-info-grid div span','#logout-button'
  ];
  function applyLanguage(lang) {
    const dict = languageText[lang] || languageText.es;
    translatableSelectors.forEach(selector => document.querySelectorAll(selector).forEach(node => {
      const original = node.dataset.originalText || node.textContent.trim();
      if (!node.dataset.originalText) node.dataset.originalText = original;
      if (dict[original]) node.textContent = dict[original];
    }));
    document.getElementById('language-title').textContent = dict['language-title'];
    document.getElementById('language-description').textContent = dict['language-description'];
    document.documentElement.lang = lang;
    if (languageSelect) languageSelect.value = lang;
    try { localStorage.setItem('blex-dashboard-language', lang); } catch (_) {}
  }
  if (languageSelect) {
    let savedLanguage = 'es';
    try { savedLanguage = localStorage.getItem('blex-dashboard-language') || 'es'; } catch (_) {}
    applyLanguage(savedLanguage);
    languageSelect.addEventListener('change', () => applyLanguage(languageSelect.value));
  }

  function closeSidebar() {
    sidebar.hidden = true;
    backdrop.hidden = true;
    sidebarToggle.setAttribute('aria-expanded', 'false');
  }
  function showSection(section) {
    document.documentElement.classList.toggle('nitro-christmas-mode', section === 'nitro');
    dashboard.hidden = section !== 'home';
    serversContent.hidden = section !== 'servers';
    adminView.hidden = true;
    supportContent.hidden = section !== 'support';
    allTicketsContent.hidden = section !== 'tickets';
    staffContent.hidden = section !== 'staff';
    miniGameContent.hidden = section !== 'minigame';
    if (nitroContent) nitroContent.hidden = section !== 'nitro';
    navHome.classList.toggle('active', section === 'home');
    navServers.classList.toggle('active', section === 'servers');
    navSupport.classList.toggle('active', section === 'support');
    navTickets.classList.toggle('active', section === 'tickets');
    navStaff.classList.toggle('active', section === 'staff');
    navMiniGame.classList.toggle('active', section === 'minigame');
    if (navNitro) navNitro.classList.toggle('active', section === 'nitro');
    closeSidebar();
    if (section === 'servers') loadServers();
    if (section === 'tickets') {
      if (allTicketsHeading) allTicketsHeading.hidden = false;
      if (allTicketsList) allTicketsList.hidden = false;
      if (webTicketArea) webTicketArea.hidden = true;
      activeWebTicketId = null;
      renderAllWebTickets();
    }
    if (section === 'staff') loadStaff();
  }
  sidebarToggle.addEventListener('click', () => {
    const opening = sidebar.hidden;
    sidebar.hidden = !opening;
    backdrop.hidden = !opening;
    sidebarToggle.setAttribute('aria-expanded', String(opening));
  });
  backdrop.addEventListener('click', closeSidebar);
  navHome.addEventListener('click', () => showSection('home'));
  navServers.addEventListener('click', () => showSection('servers'));
  navSupport.addEventListener('click', () => showSection('support'));
  navTickets.addEventListener('click', () => showSection('tickets'));
  navStaff.addEventListener('click', () => showSection('staff'));
  navMiniGame.addEventListener('click', () => showSection('minigame'));
  function showNitroNotice(message, type = 'error') {
    let notice = document.getElementById('nitro-access-notice');
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'nitro-access-notice';
      notice.className = 'nitro-access-notice';
      notice.setAttribute('role', 'status');
      notice.setAttribute('aria-live', 'polite');
      document.body.appendChild(notice);
    }
    notice.className = 'nitro-access-notice ' + (type === 'success' ? 'is-success' : 'is-error');
    notice.innerHTML = '<span class="nitro-notice-mark" aria-hidden="true">' + (type === 'success' ? '✦' : '！') + '</span><span class="nitro-notice-copy"><strong>' + (type === 'success' ? 'Acceso confirmado' : 'No se pudo verificar NITRO') + '</strong><small></small></span><button type="button" class="nitro-notice-close" aria-label="Cerrar">×</button>';
    notice.querySelector('small').textContent = message;
    notice.querySelector('.nitro-notice-close').addEventListener('click', () => notice.remove());
    clearTimeout(window.__nitroNoticeTimer);
    window.__nitroNoticeTimer = setTimeout(() => notice.remove(), 6500);
  }

  if (navNitro) navNitro.addEventListener('click', async () => {
    if (navNitro.disabled) return;
    navNitro.disabled = true;
    const label = navNitro.querySelector('span');
    const previousLabel = label ? label.textContent : 'NITRO';
    if (label) label.textContent = 'Verificando...';
    try {
      const response = await fetch('/api/nitro?check=' + Date.now(), { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { 'Accept': 'application/json' } });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.allowed !== true) {
        const messages = {
          unauthorized: 'Tu sesión necesita actualizarse. Cierra sesión y vuelve a entrar con Discord.',
          nitro_basic: 'Tu cuenta tiene Nitro Basic. Esta edición requiere Nitro Classic o Nitro completo.',
          no_nitro: 'Para entrar a NITRO necesitas Discord Nitro Classic o Nitro completo.',
          unavailable: 'El servidor no pudo completar la verificación. Inténtalo nuevamente en unos minutos.'
        };
        showNitroNotice(messages[result.reason] || 'No se pudo validar el acceso. Código: ' + response.status + '.');
        console.warn('Verificación NITRO rechazada:', response.status, result.reason || 'sin_detalle');
        return;
      }
      document.documentElement.classList.add('nitro-member');
      showSection('nitro');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      console.error('No se pudo verificar Nitro:', error);
      showNitroNotice('No se pudo conectar con el servicio de verificación. Revisa tu conexión e inténtalo otra vez.');
    } finally {
      navNitro.disabled = false;
      if (label) label.textContent = previousLabel;
    }
  });
  document.querySelectorAll('[data-footer-section]').forEach(link => {
    link.addEventListener('click', event => {
      event.preventDefault();
      const section = link.dataset.footerSection;
      if (section === 'support') {
        document.getElementById('support-discord-user').value = accountName.textContent || 'Cuenta de Discord';
      }
      showSection(section);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  let staffLoaded = false;
  async function loadStaff() {
    if (staffLoaded) return;
    staffGrid.textContent = 'Cargando perfil...';
    try {
      const response = await fetch('/api/staff', { credentials: 'same-origin' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cargar el equipo.');
      staffGrid.replaceChildren();
      for (const member of data.staff || []) {
        const card = document.createElement('article');
        card.className = 'staff-card';
        const image = document.createElement('img');
        image.className = 'staff-avatar';
        image.alt = 'Avatar de ' + member.username;
        image.src = member.avatar
          ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(member.id)}/${encodeURIComponent(member.avatar)}.png?size=256`
          : 'https://cdn.discordapp.com/embed/avatars/0.png';
        const details = document.createElement('div');
        details.className = 'staff-details';
        const name = document.createElement('h2');
        name.textContent = member.globalName || member.username;
        const username = document.createElement('p');
        username.textContent = '@' + member.username;
        const role = document.createElement('span');
        role.className = 'staff-role';
        role.textContent = 'FOUNDER';
        details.append(name, username, role);
        card.append(image, details);
        staffGrid.append(card);
      }
      if (!staffGrid.children.length) staffGrid.textContent = 'No hay perfiles disponibles.';
      staffLoaded = true;
    } catch (error) {
      staffGrid.textContent = error.message || 'No se pudo cargar el perfil del equipo.';
    }
  }

  const ticketFeedback = document.getElementById('discord-ticket-feedback');
  const ticketCategoryButtons = Array.from(document.querySelectorAll('[data-ticket-category]'));
  const webTicketArea = document.getElementById('web-ticket-area');
  const allTicketsHeading = allTicketsContent.querySelector('.dashboard-heading');
  // Los tickets viven solo en memoria: al cerrar o recargar la página se pierden.
  const webTickets = [];
  let activeWebTicketId = null;
  const supportStaffId = '1574644219820253266';

  function renderAllWebTickets() {
    if (!allTicketsList) return;
    allTicketsList.replaceChildren();
    if (ticketsTotal) ticketsTotal.textContent = webTickets.length + (webTickets.length === 1 ? ' TICKET' : ' TICKETS');
    const groups = [
      { title: 'Activos', status: 'Abierto', className: 'is-open' },
      { title: 'Cerrados', status: 'Cerrado', className: 'is-closed' }
    ];
    if (!webTickets.length) {
      const empty = document.createElement('div');
      empty.className = 'all-tickets-empty';
      empty.textContent = 'Todavía no hay tickets creados en esta sesión.';
      allTicketsList.append(empty);
      return;
    }
    groups.forEach(group => {
      const tickets = [...webTickets].filter(ticket => ticket.status === group.status).reverse();
      const section = document.createElement('section');
      section.className = 'ticket-list-group';
      const heading = document.createElement('h2');
      heading.textContent = group.title;
      const count = document.createElement('span');
      count.textContent = String(tickets.length);
      heading.append(count);
      section.append(heading);
      if (!tickets.length) {
        const empty = document.createElement('p');
        empty.className = 'ticket-group-empty';
        empty.textContent = group.status === 'Abierto' ? 'No hay tickets activos.' : 'No hay tickets cerrados.';
        section.append(empty);
      }
      tickets.forEach(ticket => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'all-ticket-card all-ticket-card-button';
        const details = document.createElement('span');
        details.className = 'all-ticket-details';
        const title = document.createElement('strong');
        title.textContent = ticket.category + ' · #' + ticket.number;
        const owner = document.createElement('span');
        owner.textContent = ticket.ownerName + ' · ' + new Date(ticket.createdAt).toLocaleString('es-CO');
        const status = document.createElement('span');
        status.className = 'all-ticket-status ' + group.className;
        status.textContent = ticket.status;
        details.append(title, owner, status);
        const arrow = document.createElement('span');
        arrow.className = 'all-ticket-arrow';
        arrow.textContent = '›';
        card.append(details, arrow);
        card.addEventListener('click', () => openWebTicket(ticket));
        section.append(card);
      });
      allTicketsList.append(section);
    });
  }

  function openWebTicket(ticket) {
    activeWebTicketId = ticket.id;
    showSection('tickets');
    allTicketsHeading.hidden = true;
    allTicketsList.hidden = true;
    ticketCategoryButtons.forEach(button => {
      button.disabled = ticket.status === 'Abierto';
      button.classList.toggle('selected', ticket.status === 'Abierto' && button.dataset.ticketCategory === ticket.category);
    });
    renderWebTicket(ticket);
  }

  function closeWebTicketChat() {
    webTicketArea.hidden = true;
    allTicketsHeading.hidden = false;
    allTicketsList.hidden = false;
    activeWebTicketId = null;
    renderAllWebTickets();
  }

  function renderWebTicket(ticket) {
    if (!webTicketArea || !ticket) return;
    webTicketArea.replaceChildren();
    const header = document.createElement('div');
    header.className = 'web-ticket-header';
    const heading = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = ticket.category;
    const meta = document.createElement('p');
    meta.textContent = 'Ticket #' + ticket.number + ' · ' + ticket.status + ' · ' + new Date(ticket.createdAt).toLocaleString('es-CO');
    const owner = document.createElement('div');
    owner.className = 'web-ticket-owner';
    const ownerAvatar = document.createElement('img');
    ownerAvatar.src = ticket.ownerAvatar || 'https://cdn.discordapp.com/embed/avatars/0.png';
    ownerAvatar.alt = '';
    const ownerInfo = document.createElement('div');
    const ownerName = document.createElement('strong');
    ownerName.textContent = ticket.ownerName;
    const ownerRole = document.createElement('span');
    ownerRole.textContent = ticket.ownerId === supportStaffId ? 'STAFF · ACTIVO' : 'USUARIO';
    ownerRole.className = ticket.ownerId === supportStaffId ? 'web-ticket-staff-status' : 'web-ticket-user-status';
    ownerInfo.append(ownerName, ownerRole);
    owner.append(ownerAvatar, ownerInfo);
    heading.append(title, meta, owner);
    const actions = document.createElement('div');
    actions.className = 'web-ticket-header-actions';
    const statusButton = document.createElement('button');
    statusButton.type = 'button';
    statusButton.className = 'web-ticket-close';
    statusButton.textContent = ticket.status === 'Abierto' ? 'Cerrar ticket' : 'Reabrir ticket';
    statusButton.addEventListener('click', () => {
      ticket.status = ticket.status === 'Abierto' ? 'Cerrado' : 'Abierto';
      ticketFeedback.textContent = ticket.status === 'Cerrado'
        ? 'Ticket cerrado. Puedes volver a abrirlo cuando lo necesites.'
        : 'Ticket reabierto. Ya puedes continuar la conversación.';
      renderAllWebTickets();
      renderWebTicket(ticket);
      ticketCategoryButtons.forEach(button => {
        button.disabled = ticket.status === 'Abierto';
        button.classList.toggle('selected', ticket.status === 'Abierto' && button.dataset.ticketCategory === ticket.category);
      });
    });
    const exit = document.createElement('button');
    exit.type = 'button';
    exit.className = 'web-ticket-exit';
    exit.setAttribute('aria-label', 'Volver al listado de tickets');
    exit.title = 'Volver al listado';
    exit.textContent = '×';
    exit.addEventListener('click', closeWebTicketChat);
    actions.append(statusButton, exit);
    header.append(heading, actions);

    const messages = document.createElement('div');
    messages.className = 'web-ticket-messages';
    ticket.messages.forEach(item => {
      const bubble = document.createElement('article');
      bubble.className = 'web-ticket-message-item';
      const author = document.createElement('strong');
      author.textContent = item.author;
      if (item.authorId === supportStaffId) {
        const staffTag = document.createElement('span');
        staffTag.className = 'web-ticket-staff-tag';
        staffTag.textContent = 'STAFF';
        author.append(' ', staffTag);
      }
      const body = document.createElement('p');
      body.textContent = item.content;
      const time = document.createElement('small');
      time.textContent = new Date(item.createdAt).toLocaleString('es-CO');
      bubble.append(author, body, time);
      messages.appendChild(bubble);
    });

    const form = document.createElement('form');
    form.className = 'web-ticket-reply';
    const input = document.createElement('textarea');
    input.name = 'message';
    input.rows = 2;
    input.maxLength = 2000;
    input.placeholder = ticket.status === 'Abierto' ? 'Escribe tu mensaje...' : 'Este ticket está cerrado. Reábrelo para responder.';
    input.required = true;
    input.disabled = ticket.status !== 'Abierto';
    const send = document.createElement('button');
    send.type = 'submit';
    send.textContent = 'Enviar mensaje';
    send.disabled = ticket.status !== 'Abierto';
    form.append(input, send);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const content = input.value.trim();
      if (!content || ticket.status !== 'Abierto') return;
      ticket.messages.push({ author: ticket.ownerName, authorId: ticket.ownerId, content, createdAt: new Date().toISOString() });
      renderWebTicket(ticket);
    });
    webTicketArea.append(header, messages, form);
    webTicketArea.hidden = false;
  }

  ticketCategoryButtons.forEach(button => {
    button.addEventListener('click', () => {
      const category = button.dataset.ticketCategory;
      const current = webTickets.find(item => item.id === activeWebTicketId && item.status === 'Abierto');
      if (current) {
        ticketFeedback.textContent = 'Ya tienes un ticket abierto en esta sesión.';
        return;
      }
      const ticket = {
        id: 'ticket-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
        number: String(webTickets.length + 1).padStart(4, '0'),
        category,
        status: 'Abierto',
        ownerId: String(window.__blexDiscordUserId || ''),
        ownerName: String(window.__blexDiscordUsername || 'Usuario'),
        ownerAvatar: String(window.__blexDiscordAvatar || ''),
        createdAt: new Date().toISOString(),
        messages: [{
          author: 'Sistema',
          content: 'Tu ticket ha sido creado. Describe aquí tu consulta; los mensajes se conservarán mientras esta página permanezca abierta.',
          createdAt: new Date().toISOString()
        }]
      };
    const currentUserId = String(window.__blexDiscordUserId || '');
    if (currentUserId === supportStaffId) {
      ticket.ownerName = String(window.__blexDiscordUsername || 'Staff');
      ticket.messages.push({ author: ticket.ownerName, authorId: supportStaffId, content: 'Staff conectado a esta sesión.', createdAt: new Date().toISOString() });
    }
      webTickets.push(ticket);
      renderAllWebTickets();
      activeWebTicketId = ticket.id;
      ticketCategoryButtons.forEach(item => {
        item.classList.toggle('selected', item === button);
        item.disabled = true;
      });
      ticketFeedback.textContent = 'Ticket creado correctamente. Consulta tu conversación en la sección Tickets.';
      openWebTicket(ticket);
    });
  });

  async function loadServers() {
    serversGrid.textContent = 'Cargando tus servidores...';
    try {
      const response = await fetch('/api/guilds', { credentials: 'same-origin' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudieron cargar los servidores');
      serversGrid.replaceChildren();
      serversGrid.dataset.loaded = 'true';
      if (!data.guilds.length) {
        const empty = document.createElement('p');
        empty.className = 'servers-state';
        empty.textContent = 'Tu cuenta no tiene servidores disponibles.';
        serversGrid.appendChild(empty);
      }
      data.guilds.forEach(guild => {
        const card = document.createElement('article');
        card.className = 'server-card';
        const icon = document.createElement('div');
        icon.className = 'server-icon';
        if (guild.icon) {
          const img = document.createElement('img');
          img.src = 'https://cdn.discordapp.com/icons/' + encodeURIComponent(guild.id) + '/' + encodeURIComponent(guild.icon) + '.png?size=96';
          img.alt = '';
          icon.appendChild(img);
        } else {
          icon.textContent = (guild.name || '?').slice(0, 1).toUpperCase();
        }
        const details = document.createElement('div');
        details.className = 'server-details';
        const name = document.createElement('strong');
        name.textContent = guild.name;
        const status = document.createElement('span');
        status.className = 'server-status';
        status.textContent = guild.botPresent ? 'My Support está en este servidor' : 'My Support no está en este servidor';
        details.append(name, status);
        const action = document.createElement('button');
        action.className = 'server-action';
        action.type = 'button';
        if (guild.botPresent) {
          action.textContent = 'Administración';
          action.addEventListener('click', async () => {
            window.__blexCurrentGuildId = guild.id;
            serversContent.hidden = true;
            adminView.hidden = false;
            document.getElementById('admin-server-name').textContent = guild.name;
            const loadingStatus=document.getElementById('economy-save-status');
            if(loadingStatus)loadingStatus.textContent='Cargando configuración guardada de My Support…';
            try {
              await window.blexLoadGuildConfig();
              loadEconomyDraft(); renderEconomySection(economyCurrentKey);
              welcomeLoad(); welcomeFillForm(); welcomeUpdatePreview();
              suggestionsLoad(); moderationLoad(); loadLevelsDraft(); renderLevelsSection(levelsCurrentKey);
              if(loadingStatus)loadingStatus.textContent='✓ Configuración del servidor cargada desde My Support.';
            } catch(error) {
              loadEconomyDraft(); renderEconomySection(economyCurrentKey);
              welcomeLoad(); welcomeFillForm(); welcomeUpdatePreview();
              suggestionsLoad(); moderationLoad(); loadLevelsDraft(); renderLevelsSection(levelsCurrentKey);
              if(loadingStatus)loadingStatus.textContent='No se pudo cargar desde el bot: '+error.message;
            }
          });
        } else {
          action.textContent = 'Invitar';
          action.addEventListener('click', () => {
            const invite = 'https://discord.com/oauth2/authorize?client_id=1578505592585191585&scope=bot%20applications.commands&permissions=0&guild_id=' + encodeURIComponent(guild.id) + '&disable_guild_select=true';
            const inviteWindow = window.open(invite, '_blank', 'noopener,noreferrer');
            // Al volver de Discord, actualizar la lista para detectar la incorporación del bot.
            if (inviteWindow) {
              const refreshOnReturn = () => {
                if (!inviteWindow.closed) return;
                window.removeEventListener('focus', refreshOnReturn);
                loadServers();
              };
              window.addEventListener('focus', refreshOnReturn);
            }
            setTimeout(loadServers, 5000);
          });
        }
        card.append(icon, details, action);
        serversGrid.appendChild(card);
      });
      serversNote.textContent = data.botCheckAvailable
        ? 'La presencia de My Support se comprueba con el bot.'
        : 'Configura DISCORD_BOT_TOKEN en Vercel para detectar en qué servidores está My Support.';
    } catch (error) {
      serversGrid.replaceChildren();
      const message = document.createElement('p');
      message.className = 'servers-state';
      message.textContent = error.message || 'Error al cargar los servidores.';
      serversGrid.appendChild(message);
      serversGrid.dataset.loaded = '';
    }
  }
  const ticketsSectionInfo = {
    create:{icon:'🎫',title:'Crear panel',description:'Configura todos los detalles del sistema de soporte en un solo panel.'},
    edit:{icon:'✏️',title:'Editar panel',description:'Selecciona un panel guardado para modificarlo, actualizarlo o eliminarlo.'},
    stats:{icon:'📊',title:'Estadísticas',description:'Consulta la actividad del sistema de tickets de tu servidor.'}
  };
  const ticketsFieldGroups = [
    {title:'1. Información del panel',description:'Define cómo se verá el panel que publicarán los miembros.',fields:[
      ['ticketPanelName','Nombre interno del panel','text','Centro de soporte'],
      ['ticketPanelTitle','Título del panel','text','¿Necesitas ayuda?'],
      ['ticketPanelDescription','Descripción del panel','text','Abre un ticket y nuestro equipo te atenderá.'],
      ['ticketPanelImage','URL de imagen','url','https://'],
      ['ticketPanelColor','Color del embed','color','#6d4aff'],
      ['ticketPanelType','Tipo de apertura','select',['Menú de selección','Botones']],
      ['ticketPanelButton','Texto del botón de apertura','text','Abrir ticket'],
      ['ticketPanelEmoji','Emoji del botón','text','🎫'],
      ['ticketPanelButtonStyle','Estilo del botón','select',['Primario','Secundario','Éxito']]
    ]},
    {title:'2. Publicación en Discord',description:'Elige dónde se publicará el panel. Los selectores reales se cargarán al conectar la API del bot.',fields:[
      ['ticketPanelChannel','ID del canal de publicación','text','ID del canal de Discord'],
      ['ticketPanelEnabled','Panel habilitado','checkbox',true]
    ]},
    {title:'4. Configuración de apertura',description:'Controla los límites y el comportamiento al crear un ticket.',fields:[
      ['ticketMaxOpen','Máximo de tickets abiertos por usuario','number','1'],
      ['ticketChannelFormat','Nombre automático del canal','text','ticket-{username}'],
      ['ticketWelcomeMessage','Mensaje de bienvenida','text','Hola {user}, cuéntanos cómo podemos ayudarte.'],
      ['ticketAutoMentionRoles','IDs de roles que se mencionan al abrir','text','IDs separados por coma'],
      ['ticketAllowDuplicates','Permitir tickets duplicados','checkbox',false],
      ['ticketPrivateAccess','Crear canales privados','checkbox',true]
    ]},
    {title:'5. Permisos y personal',description:'Define quién puede ver, reclamar y administrar las solicitudes.',fields:[
      ['ticketStaffRoles','IDs de roles de soporte','text','IDs separados por coma'],
      ['ticketStaffMembers','IDs de usuarios autorizados','text','IDs separados por coma'],
      ['ticketAdminRoles','IDs de roles administradores','text','IDs separados por coma'],
      ['ticketCanClaim','Permitir reclamar tickets','checkbox',true],
      ['ticketCanManage','Permitir administrar tickets','checkbox',true],
      ['ticketCanAddUsers','Permitir añadir participantes','checkbox',true],
      ['ticketCanRemoveUsers','Permitir retirar participantes','checkbox',true]
    ]},
    {title:'6. Gestión de tickets',description:'Activa las acciones que estarán disponibles durante la atención.',fields:[
      ['ticketCanClose','Botón cerrar','checkbox',true],
      ['ticketCanReopen','Permitir reabrir','checkbox',true],
      ['ticketCanTransfer','Permitir transferir responsable','checkbox',true],
      ['ticketCanRename','Permitir cambiar nombre','checkbox',true],
      ['ticketCanChangeCategory','Permitir cambiar categoría','checkbox',true],
      ['ticketCanLock','Permitir bloquear y desbloquear','checkbox',true]
    ]},
    {title:'7. Mensajes personalizados',description:'Personaliza los mensajes del sistema y sus botones.',fields:[
      ['ticketClaimMessage','Mensaje al reclamar','text','{staff} se encargará de tu solicitud.'],
      ['ticketCloseMessage','Mensaje al cerrar','text','Este ticket ha sido cerrado.'],
      ['ticketEmbedTitle','Título del mensaje','text','Centro de soporte'],
      ['ticketEmbedDescription','Descripción del mensaje','text','Nuestro equipo está aquí para ayudarte.'],
      ['ticketEmbedColor','Color de los mensajes','color','#6d4aff'],
      ['ticketCustomButtons','Texto de botones','text','Reclamar, Cerrar']
    ]},
    {title:'8. Transcripciones',description:'Guarda las conversaciones cuando se cierre un ticket.',fields:[
      ['ticketTranscriptEnabled','Generar transcripción al cerrar','checkbox',true],
      ['ticketTranscriptChannel','ID del canal de transcripciones','text','ID del canal'],
      ['ticketTranscriptAuthors','Incluir autores','checkbox',true],
      ['ticketTranscriptTimestamps','Incluir fecha y hora','checkbox',true],
      ['ticketTranscriptHistory','Conservar historial','checkbox',true]
    ]},
    {title:'9. Registros',description:'Selecciona dónde se registran las acciones del equipo.',fields:[
      ['ticketLogsChannel','ID del canal de registros','text','ID del canal'],
      ['ticketLogOpened','Registrar tickets creados','checkbox',true],
      ['ticketLogClaimed','Registrar tickets reclamados','checkbox',true],
      ['ticketLogClosed','Registrar tickets cerrados','checkbox',true],
      ['ticketLogStaff','Registrar responsable de cada acción','checkbox',true]
    ]}
  ];
  let ticketsCurrentKey='create';
  let ticketsData={panels:[]};
  let ticketsSelectedId='';
  const ticketsEditor=document.getElementById('tickets-editor');
  const ticketsSaveStatus=document.getElementById('tickets-save-status');
  function ticketsStorageKey(){return 'blex-tickets-draft:'+(window.__blexCurrentGuildId||'server');}
  function loadTicketsDraft(){
    try{ticketsData=JSON.parse(localStorage.getItem(ticketsStorageKey())||'{}')||{};}catch(_){ticketsData={};}
    if(!Array.isArray(ticketsData.panels))ticketsData.panels=[];
  }
  function saveTicketsDraft(message='Cambios guardados'){
    try{
      localStorage.setItem(ticketsStorageKey(),JSON.stringify(ticketsData));
      ticketsSaveStatus.textContent='Borrador guardado en este navegador. Para aplicarlo en Discord hay que conectar la API del bot.';
      ticketsSaveStatus.dataset.state='saved';
      window.blexNotify(message,'La configuración se guardó correctamente.');
    }catch(_){
      ticketsSaveStatus.textContent='No se pudo guardar el borrador en este navegador.';
      ticketsSaveStatus.dataset.state='error';
      window.blexNotify('No se pudo guardar','Comprueba el espacio disponible del navegador.','error');
    }
  }
  function ticketsReadForm(form){
    const values=economyReadForm(form);
    try{values.ticketCategories=JSON.parse(form.dataset.ticketCategories||'[]');}catch(_){values.ticketCategories=[];}
    return values;
  }
  function ticketsBuildForm(values,mode){
    const form=document.createElement('form');form.className='economy-settings-form';
    ticketsFieldGroups.forEach(group=>{
      const heading=document.createElement('div');heading.className='economy-form-heading';
      const title=document.createElement('h4');title.textContent=group.title;
      const desc=document.createElement('p');desc.textContent=group.description;
      heading.append(title,desc);form.append(heading);
      const grid=document.createElement('div');grid.className='economy-fields-grid';
      group.fields.forEach(field=>grid.append(makeEconomyField(field,values[field[0]])));
      form.append(grid);
    });

    // Categorías creadas con el botón, cada una con nombre, emoji y descripción.
    let categories=Array.isArray(values.ticketCategories)?values.ticketCategories.map(item=>({...item})):[];
    const categoryCard=document.createElement('section');categoryCard.className='economy-action-form';
    const categoryTitle=document.createElement('h4');categoryTitle.textContent='3. Categorías de soporte';
    const categoryDescription=document.createElement('p');categoryDescription.textContent='Añade las opciones que aparecerán en el menú o como botones del panel.';
    categoryCard.append(categoryTitle,categoryDescription);
    const categoryFields=document.createElement('div');categoryFields.className='economy-fields-grid';
    const makeCategoryInput=(labelText,placeholder,type='text')=>{
      const wrap=document.createElement('label');wrap.className='economy-field';
      const label=document.createElement('span');label.textContent=labelText;
      const input=document.createElement('input');input.type=type;input.placeholder=placeholder;input.className='economy-filter-input';
      input.style.width='100%';input.style.boxSizing='border-box';
      wrap.append(label,input);categoryFields.append(wrap);return input;
    };
    const categoryName=makeCategoryInput('Nombre de la categoría','Ej. Soporte general');
    const categoryEmoji=makeCategoryInput('Emoji','🛟');
    const categoryDesc=makeCategoryInput('Descripción','Describe para qué sirve esta categoría');
    categoryCard.append(categoryFields);
    const categoryList=document.createElement('div');categoryList.className='economy-record-list';
    function renderCategoryList(){
      form.dataset.ticketCategories=JSON.stringify(categories);
      categoryList.replaceChildren();
      if(!categories.length){const empty=document.createElement('p');empty.className='economy-empty';empty.textContent='Todavía no has añadido categorías.';categoryList.append(empty);return;}
      categories.forEach((category,index)=>{
        const row=document.createElement('article');row.className='economy-record';
        const info=document.createElement('div');
        const name=document.createElement('strong');name.textContent=(category.emoji||'🎫')+' '+category.name;
        const desc=document.createElement('p');desc.textContent=category.description||'Sin descripción';
        info.append(name,desc);
        const remove=economyButton('Eliminar',()=>{
          categories.splice(index,1);renderCategoryList();ticketsAutosave(form,mode,true);
        },true);
        row.append(info,remove);categoryList.append(row);
      });
    }
    const addCategory=economyButton('＋ Añadir categoría',()=>{
      if(categories.length>=6){window.blexNotify('Límite alcanzado','Cada panel puede tener un máximo de 6 categorías.','error');return;}
      const name=categoryName.value.trim();
      const emoji=categoryEmoji.value.trim();
      const description=categoryDesc.value.trim();
      if(!name){window.blexNotify('Falta el nombre','Escribe el nombre de la categoría.','error');categoryName.focus();return;}
      if(!emoji){window.blexNotify('Falta el emoji','Añade un emoji para identificar la categoría.','error');categoryEmoji.focus();return;}
      if(!description){window.blexNotify('Falta la descripción','Escribe una breve descripción.','error');categoryDesc.focus();return;}
      categories.push({id:'cat-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),name,emoji,description});
      categoryName.value='';categoryEmoji.value='';categoryDesc.value='';
      renderCategoryList();ticketsAutosave(form,mode,true);
    });
    categoryCard.append(addCategory,categoryList);form.append(categoryCard);renderCategoryList();

    const hint=document.createElement('p');hint.className='economy-inline-note';
    hint.textContent='Los cambios se guardan automáticamente como borrador. La publicación y creación de canales en Discord requiere conectar la API del bot.';
    form.append(hint);
    form.addEventListener('input',()=>ticketsAutosave(form,mode));
    form.addEventListener('change',()=>ticketsAutosave(form,mode,true));
    return form;
  }
  let ticketsSaveTimer;
  function ticketsAutosave(form,mode,immediate=false){
    const values=ticketsReadForm(form);
    const savedCategories=(()=>{try{return JSON.parse(form.dataset.ticketCategories||'[]');}catch(_){return[];}})();
    values.ticketCategories=savedCategories;
    if(mode==='edit'){
      const panel=ticketsData.panels.find(item=>item.id===ticketsSelectedId);
      if(panel){
        const existing=Array.isArray(panel.values.ticketCategories)?panel.values.ticketCategories:[];
        values.ticketCategories=existing;
        panel.values=values;
      }
    }else{
      values.ticketCategories=Array.isArray(ticketsData.panelDraft?.ticketCategories)?ticketsData.panelDraft.ticketCategories:[];
      ticketsData.panelDraft=values;
    }
    ticketsSaveStatus.textContent='Guardando cambios…';
    clearTimeout(ticketsSaveTimer);
    if(immediate)saveTicketsDraft();
    else ticketsSaveTimer=setTimeout(()=>saveTicketsDraft(),700);
  }
  function ticketsPanelSummary(panel){
    const v=panel.values||{};
    return (v.ticketPanelTitle||'Panel sin título')+' · '+(v.ticketPanelChannel||'Canal sin asignar');
  }
  function ticketsRenderCreate(){
    const form=ticketsBuildForm(ticketsData.panelDraft||{},'create');
    const actions=document.createElement('div');actions.className='economy-action-form';
    const title=document.createElement('h4');title.textContent='Guardar y publicar';
    const description=document.createElement('p');description.textContent='Guarda este panel en el dashboard. La publicación real en Discord requiere conectar el bot.';
    actions.append(title,description);
    actions.append(economyButton('Crear panel',()=>{
      const values=ticketsReadForm(form);
      const name=(values.ticketPanelName||'').trim();
      if(!name){window.blexNotify('Falta el nombre','Escribe un nombre interno para el panel.','error');return;}
      const panel={id:'ticket-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),name,values,createdAt:new Date().toISOString()};
      ticketsData.panels.push(panel);ticketsData.panelDraft={};saveTicketsDraft('Panel creado');
      renderTicketsSection('edit');
    }));
    actions.append(economyButton('Publicar panel en Discord',()=>{
      window.blexNotify('Conexión pendiente','El panel está guardado como borrador. Conecta la API de My Support para publicarlo en Discord.','error');
    },true));
    ticketsEditor.append(form,actions);
  }
  function ticketsRenderEdit(){
    const selectorCard=economyCard('Seleccionar panel','Elige uno de los paneles guardados para editar su configuración.');
    const selector=document.createElement('select');selector.className='economy-filter-input';selector.style.colorScheme='dark';
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Selecciona un panel';selector.append(placeholder);
    ticketsData.panels.forEach(panel=>{
      const option=document.createElement('option');option.value=panel.id;option.textContent=panel.name+' — '+(panel.values.ticketPanelTitle||'Sin título');selector.append(option);
    });
    selector.value=ticketsSelectedId;
    selector.addEventListener('change',()=>{ticketsSelectedId=selector.value;renderTicketsSection('edit');});
    selectorCard.append(selector);
    ticketsEditor.append(selectorCard);
    const panel=ticketsData.panels.find(item=>item.id===ticketsSelectedId);
    if(!panel){
      const empty=document.createElement('p');empty.className='economy-empty';empty.textContent=ticketsData.panels.length?'Selecciona un panel para editarlo.':'Todavía no has creado paneles de tickets.';
      ticketsEditor.append(empty);return;
    }
    const form=ticketsBuildForm(panel.values||{},'edit');ticketsEditor.append(form);
    const actions=economyCard('Acciones del panel','Guarda los cambios o elimina este panel del borrador.');
    actions.append(economyButton('Guardar cambios',()=>{panel.values=ticketsReadForm(form);panel.name=panel.values.ticketPanelName||panel.name;saveTicketsDraft('Panel actualizado');renderTicketsSection('edit');}));
    actions.append(economyButton('Actualizar panel en Discord',()=>window.blexNotify('Conexión pendiente','La actualización en Discord estará disponible al conectar la API del bot.','error'),true));
    actions.append(economyButton('Eliminar panel',()=>{
      if(!window.confirm('¿Seguro que quieres eliminar este panel guardado?'))return;
      ticketsData.panels=ticketsData.panels.filter(item=>item.id!==ticketsSelectedId);ticketsSelectedId='';saveTicketsDraft('Panel eliminado');renderTicketsSection('edit');
    },true));
    ticketsEditor.append(actions);
  }
  function ticketsRenderStats(){
    const card=document.createElement('section');card.className='economy-fields-grid';
    const metrics=[
      ['🎫','Paneles creados',ticketsData.panels.length],
      ['📂','Tickets abiertos','—'],
      ['✅','Tickets cerrados','—'],
      ['⏱️','Tiempo promedio','—']
    ];
    metrics.forEach(([icon,label,value])=>{
      const item=document.createElement('article');item.className='economy-action-form';
      const symbol=document.createElement('span');symbol.textContent=icon;symbol.style.fontSize='23px';
      const name=document.createElement('strong');name.textContent=label;
      const number=document.createElement('div');number.textContent=String(value);number.style.cssText='font-size:26px;font-weight:850;color:#f5f3ff;margin-top:8px';
      item.append(symbol,name,number);card.append(item);
    });
    ticketsEditor.append(card);
    const note=document.createElement('p');note.className='economy-inline-note';
    note.textContent='Las estadísticas de tickets abiertos, cerrados, pendientes y tiempos de atención se mostrarán cuando el bot esté conectado y envíe sus datos al dashboard.';
    ticketsEditor.append(note);
  }
  function renderTicketsSection(key){
    const section=ticketsSectionInfo[key];if(!section||!ticketsEditor)return;
    ticketsCurrentKey=key;
    document.querySelectorAll('[data-tickets-section]').forEach(item=>item.classList.toggle('active',item.dataset.ticketsSection===key));
    document.getElementById('tickets-detail-icon').textContent=section.icon;
    document.getElementById('tickets-detail-title').textContent=section.title;
    document.getElementById('tickets-detail-description').textContent=section.description;
    ticketsEditor.replaceChildren();
    const head=document.createElement('div');head.className='economy-panel-heading';
    const ico=document.createElement('span');ico.className='economy-panel-icon';ico.textContent=section.icon;
    const copy=document.createElement('div');const eyebrow=document.createElement('span');eyebrow.textContent='My Support · TICKETS';
    const title=document.createElement('h4');title.textContent=section.title;copy.append(eyebrow,title);head.append(ico,copy);ticketsEditor.append(head);
    if(key==='create')ticketsRenderCreate();
    if(key==='edit')ticketsRenderEdit();
    if(key==='stats')ticketsRenderStats();
  }
  loadTicketsDraft();
  renderTicketsSection('create');
  document.querySelectorAll('[data-tickets-section]').forEach(button=>button.addEventListener('click',()=>renderTicketsSection(button.dataset.ticketsSection)));
  // Reaction Roles: creación y edición de paneles en borrador local.
  const reactionRolesEditor=document.getElementById('reactionroles-editor');
  const reactionRolesStatus=document.getElementById('reactionroles-save-status');
  const reactionRolesInfo={
    create:{icon:'🎭',title:'Crear panel',description:'Diseña un panel y añade las opciones de roles.'},
    edit:{icon:'✏️',title:'Editar panel',description:'Selecciona un panel guardado para modificarlo o eliminarlo.'}
  };
  let reactionRolesPanels=[];
  let reactionRolesCurrent='create';
  let reactionRolesSelectedId='';
  function reactionRolesStorageKey(){return 'blex-reactionroles-panels:'+(window.__blexCurrentGuildId||'server');}
  function reactionRolesLoad(){try{const v=JSON.parse(localStorage.getItem(reactionRolesStorageKey())||'[]');reactionRolesPanels=Array.isArray(v)?v:[];}catch(_){reactionRolesPanels=[];}}
  function reactionRolesSave(){try{localStorage.setItem(reactionRolesStorageKey(),JSON.stringify(reactionRolesPanels));if(reactionRolesStatus)reactionRolesStatus.textContent='Borrador guardado en este navegador. Aún no se ha publicado en Discord.';if(window.blexNotify)window.blexNotify('Cambio guardado','El panel de Reaction Roles se guardó correctamente.');}catch(_){if(reactionRolesStatus)reactionRolesStatus.textContent='No se pudo guardar el borrador.';}}
  function rrField(label,name,value,placeholder,type='text'){const wrap=document.createElement('label');wrap.className='economy-field';const caption=document.createElement('span');caption.textContent=label;const input=document.createElement('input');input.className='economy-filter-input';input.name=name;input.type=type;input.value=value||'';input.placeholder=placeholder||'';wrap.append(caption,input);return wrap;}
  function rrSelect(label,name,options,value){const wrap=document.createElement('label');wrap.className='economy-field';const caption=document.createElement('span');caption.textContent=label;const select=document.createElement('select');select.className='economy-filter-input';select.name=name;options.forEach(option=>{const o=document.createElement('option');o.value=option;o.textContent=option;select.append(o);});select.value=value||options[0];wrap.append(caption,select);return wrap;}
  function rrCheck(label,name,checked){const wrap=document.createElement('label');wrap.className='economy-field';const input=document.createElement('input');input.type='checkbox';input.name=name;input.checked=!!checked;const text=document.createElement('span');text.textContent=label;wrap.append(input,text);return wrap;}
  function rrBuildForm(data={}){
    const form=document.createElement('form');form.className='economy-config-form';form.addEventListener('submit',e=>e.preventDefault());
    const grid=document.createElement('div');grid.className='economy-fields-grid';
    grid.append(rrField('Nombre del panel','name',data.name,'Ej. Roles de la comunidad'),rrField('Título','title',data.title,'Elige tus roles'),rrField('Descripción','description',data.description,'Selecciona los roles que quieras'),rrField('Canal de publicación · ID','channelId',data.channelId,'ID del canal de Discord'),rrSelect('Tipo de panel','type',['Reacciones','Botones','Menú desplegable'],data.type),rrSelect('Selección de roles','selection',['Múltiple','Única'],data.selection),rrCheck('Retirar el rol al deseleccionar','removeOnDeselect',data.removeOnDeselect!==false));
    form.append(grid);
    const rolesCard=document.createElement('section');rolesCard.className='economy-action-form';
    const rolesTitle=document.createElement('h4');rolesTitle.textContent='Roles del panel';
    const rolesHint=document.createElement('p');rolesHint.className='economy-inline-note';rolesHint.textContent='Añade el nombre, ID del rol y emoji. El selector real de roles de Discord estará disponible al conectar la API del bot.';
    const roleGrid=document.createElement('div');roleGrid.className='economy-fields-grid';
    const roleName=rrField('Nombre del rol','roleName','','Ej. Miembro');
    const roleId=rrField('ID del rol','roleId','','ID de Discord');
    const roleEmoji=rrField('Emoji','roleEmoji','','⭐');
    const add=document.createElement('button');add.type='button';add.className='server-action';add.textContent='＋ Añadir rol';
    const list=document.createElement('div');list.className='economy-record-list';
    let roles=Array.isArray(data.roles)?data.roles.map(x=>({...x})):[];
    function renderRoles(){list.replaceChildren();roles.forEach((role,index)=>{const row=document.createElement('div');row.className='economy-record';const label=document.createElement('strong');label.textContent=(role.emoji||'🎭')+' '+role.name+' · '+role.roleId;const remove=document.createElement('button');remove.type='button';remove.className='server-action';remove.textContent='Eliminar';remove.addEventListener('click',()=>{roles.splice(index,1);renderRoles();});row.append(label,remove);list.append(row);});}
    add.addEventListener('click',()=>{const name=roleName.querySelector('input').value.trim(),roleIdValue=roleId.querySelector('input').value.trim(),emoji=roleEmoji.querySelector('input').value.trim();if(!name||!roleIdValue){if(window.blexNotify)window.blexNotify('Faltan datos','Escribe el nombre y el ID del rol.','error');return;}if(roles.length>=25){if(window.blexNotify)window.blexNotify('Límite alcanzado','Puedes añadir hasta 25 roles por panel.','error');return;}roles.push({name,roleId:roleIdValue,emoji});roleName.querySelector('input').value='';roleId.querySelector('input').value='';roleEmoji.querySelector('input').value='';renderRoles();});
    roleGrid.append(roleName,roleId,roleEmoji);rolesCard.append(rolesTitle,rolesHint,roleGrid,add,list);form.append(rolesCard);
    const preview=document.createElement('section');preview.className='economy-action-form';const previewTitle=document.createElement('h4');previewTitle.textContent='Vista previa';const previewBody=document.createElement('div');previewBody.className='economy-record-list';
    function renderPreview(){previewBody.replaceChildren();const title=document.createElement('strong');title.textContent=form.elements.title.value||'Elige tus roles';const desc=document.createElement('p');desc.textContent=form.elements.description.value||'Selecciona los roles que quieras';previewBody.append(title,desc);roles.forEach(role=>{const item=document.createElement('div');item.className='economy-record';item.textContent=(role.emoji||'🎭')+' '+role.name;previewBody.append(item);});}
    form.addEventListener('input',renderPreview);preview.append(previewTitle,previewBody);form.append(preview);
    const actions=document.createElement('div');actions.className='economy-form-actions';
    const save=document.createElement('button');save.type='button';save.className='server-action';save.textContent=data.id?'Guardar cambios':'Guardar panel';
    save.addEventListener('click',()=>{const values={id:data.id||('rr-'+Date.now()),name:form.elements.name.value.trim(),title:form.elements.title.value.trim(),description:form.elements.description.value.trim(),channelId:form.elements.channelId.value.trim(),type:form.elements.type.value,selection:form.elements.selection.value,removeOnDeselect:form.elements.removeOnDeselect.checked,roles};if(!values.name){if(window.blexNotify)window.blexNotify('Falta el nombre','Escribe un nombre para el panel.','error');return;}const index=reactionRolesPanels.findIndex(x=>x.id===values.id);if(index>=0)reactionRolesPanels[index]=values;else reactionRolesPanels.push(values);reactionRolesSelectedId=values.id;reactionRolesSave();if(reactionRolesCurrent==='create')renderReactionRolesSection('edit');});
    const publish=document.createElement('button');publish.type='button';publish.className='server-action';publish.textContent='Publicar en Discord';publish.addEventListener('click',()=>{if(window.blexNotify)window.blexNotify('Conexión pendiente','El panel está diseñado, pero publicar y asignar roles requiere conectar la API de Discord.','error');});
    actions.append(save,publish);form.append(actions);renderRoles();renderPreview();return form;
  }
  function renderReactionRolesSection(key){const info=reactionRolesInfo[key];if(!info||!reactionRolesEditor)return;reactionRolesCurrent=key;document.querySelectorAll('[data-reactionroles-section]').forEach(b=>b.classList.toggle('active',b.dataset.reactionrolesSection===key));document.getElementById('reactionroles-detail-icon').textContent=info.icon;document.getElementById('reactionroles-detail-title').textContent=info.title;document.getElementById('reactionroles-detail-description').textContent=info.description;reactionRolesEditor.replaceChildren();const head=document.createElement('div');head.className='economy-panel-heading';const icon=document.createElement('span');icon.className='economy-panel-icon';icon.textContent=info.icon;const title=document.createElement('h4');title.textContent=info.title;head.append(icon,title);reactionRolesEditor.append(head);
    if(key==='create'){reactionRolesEditor.append(rrBuildForm());return;}
    const select=document.createElement('select');select.className='economy-filter-input';select.innerHTML='<option value="">Selecciona un panel guardado</option>';reactionRolesPanels.forEach(p=>{const o=document.createElement('option');o.value=p.id;o.textContent=p.name;select.append(o);});select.value=reactionRolesSelectedId;reactionRolesEditor.append(select);
    const editor=document.createElement('div');reactionRolesEditor.append(editor);
    function loadSelected(){editor.replaceChildren();const panel=reactionRolesPanels.find(p=>p.id===select.value);if(!panel)return;reactionRolesSelectedId=panel.id;editor.append(rrBuildForm(panel));const del=document.createElement('button');del.type='button';del.className='server-action';del.textContent='Eliminar panel';del.addEventListener('click',()=>{reactionRolesPanels=reactionRolesPanels.filter(p=>p.id!==panel.id);reactionRolesSelectedId='';reactionRolesSave();renderReactionRolesSection('edit');});editor.append(del);}
    select.addEventListener('change',loadSelected);if(select.value)loadSelected();
  }
  reactionRolesLoad();renderReactionRolesSection('create');document.querySelectorAll('[data-reactionroles-section]').forEach(b=>b.addEventListener('click',()=>renderReactionRolesSection(b.dataset.reactionrolesSection)));

  // Bienvenida y salida: configuración independiente y borradores por servidor.
  const welcomeDashboard=document.getElementById('welcome-dashboard');
  const welcomeForm=document.getElementById('welcome-settings-form');
  let welcomeCurrentSection='join';
  const welcomeDefaults={
    join:{enabled:true,channelId:'',message:'¡Bienvenido/a {user} a {server}!',imageUrl:'',roleIds:'',buttonLabel:'',buttonUrl:'',cardColor:'#7650d8',mention:false,showIdentity:true,showMemberCount:true},
    leave:{enabled:false,channelId:'',message:'{username} ha salido de {server}. Ahora somos {membercount} miembros.',imageUrl:'',roleIds:'',buttonLabel:'',buttonUrl:'',cardColor:'#7650d8',mention:false,showIdentity:true,showMemberCount:true}
  };
  let welcomeData={join:{...welcomeDefaults.join},leave:{...welcomeDefaults.leave}};
  function welcomeStorageKey(){return 'blex-welcome:'+ (window.__blexCurrentGuildId||'server');}
  function welcomeLoad(){try{const saved=JSON.parse(localStorage.getItem(welcomeStorageKey())||'{}');welcomeData={join:{...welcomeDefaults.join,...(saved.join||{})},leave:{...welcomeDefaults.leave,...(saved.leave||{})}};}catch(_){welcomeData={join:{...welcomeDefaults.join},leave:{...welcomeDefaults.leave}};}}
  function welcomePersist(){try{localStorage.setItem(welcomeStorageKey(),JSON.stringify(welcomeData));const status=document.getElementById('welcome-save-status');if(status)status.textContent='Guardando en My Support…';window.blexSyncModule('welcome',welcomeData).then(()=>{if(status)status.textContent='✓ Configuración guardada en My Support.';}).catch(e=>{if(status)status.textContent='Borrador local guardado; no se pudo aplicar: '+e.message;});return true;}catch(_){const status=document.getElementById('welcome-save-status');if(status)status.textContent='No se pudo guardar el borrador en este navegador.';return false;}}
  function welcomeReadForm(){const out={};for(const [key,value] of Object.entries(welcomeDefaults[welcomeCurrentSection])){const field=welcomeForm.elements[key];if(field)out[key]=field.type==='checkbox'?field.checked:field.value.trim();}return out;}
  function welcomeSaveCurrent(){if(!welcomeForm)return;welcomeData[welcomeCurrentSection]={...welcomeData[welcomeCurrentSection],...welcomeReadForm()};welcomePersist();}
  function welcomeFillForm(){const values=welcomeData[welcomeCurrentSection];for(const [key,value] of Object.entries(values)){const field=welcomeForm.elements[key];if(field){if(field.type==='checkbox')field.checked=Boolean(value);else field.value=value??'';}}}
  function welcomeShowSection(section,savePrevious=true){
    if(!['join','leave'].includes(section))return;
    if(savePrevious&&welcomeForm&&welcomeDashboard&&!welcomeDashboard.hidden)welcomeSaveCurrent();
    welcomeCurrentSection=section;welcomeFillForm();
    document.querySelectorAll('[data-welcome-section]').forEach(b=>b.classList.toggle('active',b.dataset.welcomeSection===section));
    const joining=section==='join';
    document.getElementById('welcome-editor-icon').textContent=joining?'👋':'🚪';
    document.getElementById('welcome-editor-title').textContent=joining?'Mensaje de bienvenida':'Mensaje de salida';
    document.getElementById('welcome-editor-description').textContent=joining?'Personaliza lo que verá cada persona al entrar.':'Configura el mensaje que se publicará cuando alguien salga.';
    document.getElementById('welcome-enabled-label').textContent=joining?'Activar mensajes de bienvenida':'Activar mensajes de salida';
    document.getElementById('welcome-identity-label').textContent=joining?'Mostrar nombre, avatar y servidor':'Mostrar nombre del usuario que salió';
    document.querySelectorAll('.welcome-join-only').forEach(el=>el.hidden=!joining);
    document.querySelectorAll('.welcome-image-field').forEach(el=>el.hidden=false);
    document.querySelectorAll('.welcome-leave-only').forEach(el=>el.hidden=joining);
    document.getElementById('welcome-reset-button').textContent=joining?'Restablecer bienvenida':'Restablecer salida';
    welcomeUpdatePreview();
  }
  function welcomeUpdatePreview(){
    if(!welcomeForm)return;
    const values=welcomeReadForm(),joining=welcomeCurrentSection==='join';
    const sample={user:'@Usuario',username:'UsuarioEjemplo',server:'BLEX Studio',membercount:'128',avatar:'https://cdn.discordapp.com/embed/avatars/0.png'};
    let message=String(values.message||'').replace(/\{(user|username|server|membercount|avatar)\}/g,(_,key)=>sample[key]);
    if(joining&&values.mention)message='@Usuario '+message.replace(/^@Usuario\s*/,'');
    document.getElementById('welcome-preview-message').textContent=message;
    document.getElementById('welcome-preview-name').textContent=joining?'Usuario de ejemplo':'Usuario que salió';
    document.getElementById('welcome-preview-server').textContent='En '+sample.server;
    document.getElementById('welcome-preview-card').style.setProperty('--welcome-card-color',values.cardColor||'#7650d8');
    const image=document.getElementById('welcome-preview-image');
    if(values.imageUrl){image.src=values.imageUrl;image.hidden=false;}else{image.removeAttribute('src');image.hidden=true;}
    const avatar=document.getElementById('welcome-preview-avatar');avatar.src=sample.avatar;avatar.hidden=joining?!values.showIdentity:!values.showIdentity;
    const button=document.getElementById('welcome-preview-button');
    if(joining&&values.buttonLabel&&values.buttonUrl){button.textContent=values.buttonLabel;button.href=values.buttonUrl;button.hidden=false;}else button.hidden=true;
    const count=document.getElementById('welcome-preview-count');count.hidden=joining||!values.showMemberCount;
    document.getElementById('welcome-preview-banner').hidden=!joining;
    document.getElementById('welcome-preview-count').textContent='👥 '+sample.membercount+' miembros';
  }
  if(welcomeDashboard&&welcomeForm){
    welcomeLoad();
    document.querySelectorAll('[data-welcome-section]').forEach(b=>b.addEventListener('click',()=>welcomeShowSection(b.dataset.welcomeSection)));
    welcomeForm.addEventListener('input',()=>{welcomeUpdatePreview();welcomeSaveCurrent();});
    welcomeForm.addEventListener('change',()=>{welcomeUpdatePreview();welcomeSaveCurrent();});
    welcomeForm.addEventListener('submit',event=>{event.preventDefault();welcomeSaveCurrent();if(window.blexNotify)window.blexNotify('Configuración guardada','El borrador de '+(welcomeCurrentSection==='join'?'bienvenida':'salida')+' quedó guardado.','success');});
    document.getElementById('welcome-reset-button').addEventListener('click',()=>{welcomeData[welcomeCurrentSection]={...welcomeDefaults[welcomeCurrentSection]};welcomeFillForm();welcomePersist();welcomeUpdatePreview();});
    document.querySelectorAll('[data-welcome-variable]').forEach(button=>button.addEventListener('click',()=>{const field=welcomeForm.elements.message;const start=field.selectionStart??field.value.length;const end=field.selectionEnd??start;const token=button.dataset.welcomeVariable;field.value=field.value.slice(0,start)+token+field.value.slice(end);field.focus();field.setSelectionRange(start+token.length,start+token.length);welcomeUpdatePreview();welcomeSaveCurrent();}));
    welcomeShowSection('join');
  }

  // Giveaways: gestión de borradores del módulo My Support.
  const giveawayDashboard = document.getElementById('giveaways-dashboard');
  const giveawayForm = document.getElementById('giveaway-form');
  const giveawayList = document.getElementById('giveaway-list');
  const giveawayFormStatus = document.getElementById('giveaway-form-status');
  let giveawayItems = [];
  let giveawayEditingId = '';
  let giveawayCurrentSection = 'create';
  const giveawaySectionMeta = {
    create: { icon: '🎁', title: 'Crear un sorteo', description: 'Configura un nuevo sorteo para tu comunidad.' },
    active: { icon: '🟢', title: 'Sorteos activos', description: 'Sorteos que todavía no han terminado ni se han cancelado.' },
    finished: { icon: '🏁', title: 'Sorteos finalizados', description: 'Sorteos cerrados o cancelados.' },
    history: { icon: '🏆', title: 'Historial de ganadores', description: 'Registro de sorteos finalizados y sus resultados.' }
  };
  function giveawayStorageKey(){ return 'blex-giveaways:'+(window.__blexCurrentGuildId||'server'); }
  function giveawayLoad(){ try { const value=JSON.parse(localStorage.getItem(giveawayStorageKey())||'[]'); giveawayItems=Array.isArray(value)?value:[]; } catch(_){ giveawayItems=[]; } }
  function giveawayPersist(){ try { localStorage.setItem(giveawayStorageKey(),JSON.stringify(giveawayItems)); return true; } catch(_){ if(giveawayFormStatus)giveawayFormStatus.textContent='No se pudo guardar. Revisa el espacio disponible del navegador.'; return false; } }
  function giveawayNotify(title,message,type='success'){ if(window.blexNotify)window.blexNotify(title,message,type); }
  function giveawayShowSection(section){
    if(!giveawaySectionMeta[section])return;
    giveawayCurrentSection=section;
    document.querySelectorAll('[data-giveaway-section]').forEach(button=>button.classList.toggle('active',button.dataset.giveawaySection===section));
    const create=section==='create';
    document.getElementById('giveaway-create-view').hidden=!create;
    document.getElementById('giveaway-list-view').hidden=create;
    if(!create){
      const meta=giveawaySectionMeta[section];
      document.getElementById('giveaway-list-icon').textContent=meta.icon;
      document.getElementById('giveaway-list-heading').textContent=meta.title;
      document.getElementById('giveaway-list-description').textContent=meta.description;
      giveawayRenderList(section);
    }
  }
  function giveawayReadForm(){
    const data=Object.fromEntries(new FormData(giveawayForm).entries());
    return {
      id: giveawayEditingId || ('gw_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8)),
      prize:String(data.prize||'').trim(), channelId:String(data.channelId||'').trim(),
      description:String(data.description||'').trim(), imageUrl:String(data.imageUrl||'').trim(),
      endsAt:String(data.endsAt||''), winners:Math.max(1,Math.min(20,Number(data.winners)||1)),
      duration:String(data.duration||'').trim(),
      requiredRoles:String(data.requiredRoles||'').split(',').map(x=>x.trim()).filter(Boolean),
      excludedRoles:String(data.excludedRoles||'').split(',').map(x=>x.trim()).filter(Boolean),
      winnerMessage:String(data.winnerMessage||'').trim(), allowExtra:giveawayForm.elements.allowExtra.checked,
      status:'active', participants:[], winnerIds:[], createdAt:Date.now(), updatedAt:Date.now()
    };
  }
  function giveawayFillForm(item){
    giveawayEditingId=item.id;
    for(const [key,value] of Object.entries({
      prize:item.prize,channelId:item.channelId,description:item.description,imageUrl:item.imageUrl,
      endsAt:item.endsAt,winners:item.winners,duration:item.duration,
      requiredRoles:(item.requiredRoles||[]).join(', '),excludedRoles:(item.excludedRoles||[]).join(', '),
      winnerMessage:item.winnerMessage
    })){ if(giveawayForm.elements[key])giveawayForm.elements[key].value=value||''; }
    giveawayForm.elements.allowExtra.checked=Boolean(item.allowExtra);
    document.getElementById('giveaway-form-heading').textContent='Editar sorteo';
    document.getElementById('giveaway-save-button').textContent='Guardar cambios';
    giveawayFormStatus.textContent='Editando borrador. Los cambios todavía no se envían a Discord.';
    giveawayShowSection('create');
    giveawayForm.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function giveawayResetForm(){
    giveawayEditingId=''; giveawayForm.reset();
    giveawayForm.elements.winners.value='1';
    document.getElementById('giveaway-form-heading').textContent='Crear un sorteo';
    document.getElementById('giveaway-save-button').textContent='Guardar sorteo';
    giveawayFormStatus.textContent='Completa los datos para guardar un borrador.';
  }
  function giveawayRenderList(section){
    if(!giveawayList)return;
    giveawayList.replaceChildren();
    const now=Date.now();
    const rows=giveawayItems.filter(item=>{
      const ended=item.status==='finished'||item.status==='cancelled'||(item.endsAt&&new Date(item.endsAt).getTime()<=now);
      if(section==='active')return !ended&&item.status!=='cancelled';
      if(section==='finished')return ended;
      return ended&&(item.winnerIds||[]).length>0;
    }).sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0));
    if(!rows.length){const empty=document.createElement('p');empty.className='economy-empty-state';empty.textContent=section==='history'?'Todavía no hay ganadores registrados.':'No hay sorteos en esta sección.';giveawayList.appendChild(empty);return;}
    rows.forEach(item=>{
      const card=document.createElement('article');card.className='giveaway-item';
      const head=document.createElement('div');head.className='giveaway-item-head';
      const title=document.createElement('strong');title.textContent='🎁 '+(item.prize||'Sorteo sin nombre');
      const status=document.createElement('span');status.className='giveaway-item-status';status.textContent=item.status==='cancelled'?'Cancelado':((item.status==='finished'||new Date(item.endsAt).getTime()<=now)?'Finalizado':'Activo');
      head.append(title,status);
      const details=document.createElement('p');details.textContent=(item.description||'Sin descripción')+' · '+(item.winners||1)+' ganador(es) · '+(item.participants||[]).length+' participantes guardados';
      const end=document.createElement('small');end.textContent='Finalización: '+(item.endsAt?new Date(item.endsAt).toLocaleString('es-CO'):'Sin fecha');
      const actions=document.createElement('div');actions.className='giveaway-item-actions';
      const edit=document.createElement('button');edit.type='button';edit.className='server-action';edit.textContent='Editar';edit.addEventListener('click',()=>giveawayFillForm(item));
      const participants=document.createElement('button');participants.type='button';participants.className='server-action';participants.textContent='Participantes';participants.addEventListener('click',()=>giveawayNotify('Participantes','La lista real aparecerá cuando el bot esté conectado a Discord.','error'));
      actions.append(edit,participants);
      if(item.status!=='cancelled'&&item.status!=='finished'){
        const finish=document.createElement('button');finish.type='button';finish.className='server-action';finish.textContent='Finalizar';finish.addEventListener('click',()=>{item.status='finished';item.updatedAt=Date.now();giveawayPersist();giveawayRenderList(section);giveawayNotify('Sorteo finalizado','Se actualizó el estado del borrador.');});
        const cancel=document.createElement('button');cancel.type='button';cancel.className='server-action';cancel.textContent='Cancelar';cancel.addEventListener('click',()=>{if(!confirm('¿Cancelar este sorteo guardado?'))return;item.status='cancelled';item.updatedAt=Date.now();giveawayPersist();giveawayRenderList(section);giveawayNotify('Sorteo cancelado','El borrador quedó cancelado.');});
        actions.append(finish,cancel);
      }
      card.append(head,details,end,actions);giveawayList.appendChild(card);
    });
  }
  if(giveawayDashboard&&giveawayForm){
    giveawayLoad();
    document.querySelectorAll('[data-giveaway-section]').forEach(button=>button.addEventListener('click',()=>giveawayShowSection(button.dataset.giveawaySection)));
    giveawayForm.addEventListener('submit',async event=>{
      event.preventDefault();
      const channel=giveawayForm.elements.channelId.value.trim();
      if(!/^\d{17,20}$/.test(channel)){giveawayFormStatus.textContent='Introduce un ID de canal de Discord válido (17–20 números).';return;}
      const ends=new Date(giveawayForm.elements.endsAt.value);
      if(!Number.isFinite(ends.getTime())||ends.getTime()<=Date.now()){giveawayFormStatus.textContent='La fecha de finalización debe ser futura.';return;}
      if(giveawayEditingId){giveawayFormStatus.textContent='La edición de sorteos ya publicados se habilitará después; crea uno nuevo para publicarlo.';return;}
      const item=giveawayReadForm();
      giveawayFormStatus.textContent='Publicando sorteo en Discord…';
      try{
        const result=await window.blexSyncModule('giveaways',{action:'create',...item});
        const published=result.item||item;
        giveawayItems.unshift(published);
        giveawayPersist();
        giveawayResetForm();
        giveawayFormStatus.textContent='✓ Sorteo publicado correctamente en Discord.';
        giveawayNotify('Sorteo publicado','El sorteo ya está activo en el canal de Discord.');
      }catch(error){
        giveawayFormStatus.textContent='No se pudo publicar: '+error.message;
        giveawayNotify('No se pudo publicar el sorteo',error.message,'error');
      }
    });
    document.getElementById('giveaway-reset-button').addEventListener('click',giveawayResetForm);
  }

  const serverModuleInfo = {
    economy: { icon: '🪙', title: 'Economía', description: 'Monedas, banco, pagos, tienda, trabajos e inventario.' },
    levels: { icon: '📈', title: 'Niveles y experiencia', description: 'XP, rangos, recompensas, roles por nivel y logros.' },
    reactionroles: { icon: '🎭', title: 'Reaction Roles', description: 'Asignación de roles mediante reacciones o botones.' },
    giveaways: { icon: '🎁', title: 'Giveaways', description: 'Sorteos para la comunidad.' },
    welcome: { icon: '👋', title: 'Bienvenida y salida', description: 'Mensajes de entrada y despedida, tarjetas y roles automáticos.' },
    suggestions: { icon: '💡', title: 'Sugerencias', description: 'Configuración de sugerencias.' },
    moderation: { icon: '🛡️', title: 'Moderación', description: 'Configuración de moderación.' }
  };

  // Selectores de recursos reales de Discord: canal, categoría, rol y miembro.
  const studioResourceCache = new Map();
  function studioResourceKind(input) {
    if (input.dataset.resourceSelect) return input.dataset.resourceSelect;
    const label = (input.closest('label')?.textContent || '') + ' ' + input.name + ' ' + input.placeholder;
    const value = label.toLocaleLowerCase();
    if (/categor[ií]a/.test(value) && /(id|seleccion|buscar)/.test(value)) return 'categories';
    if (/canal/.test(value) && (/(id|seleccion|buscar)/.test(value) || /channel/i.test(input.name))) return 'channels';
    if (/rol/.test(value) && (/(id|seleccion|buscar)/.test(value) || /role/i.test(input.name))) return 'roles';
    if (/(usuario|miembro)/.test(value) && (/(id|seleccion|buscar)/.test(value) || /member|user/i.test(input.name))) return 'members';
    return '';
  }
  function studioResourceLabel(kind) {
    return ({channels:'canal',categories:'categoría',roles:'rol',members:'miembro'})[kind] || 'elemento';
  }
  function studioEnhanceResourceFields(root=document) {
    const scope = root.querySelectorAll ? root : document;
    scope.querySelectorAll('#server-admin-view input:not([type=checkbox]):not([type=hidden]):not(.studio-resource-search):not(.studio-resource-original)').forEach(input => {
      if (input.dataset.resourceEnhanced === 'true') return;
      const kind = studioResourceKind(input);
      if (!kind) return;
      input.dataset.resourceEnhanced = 'true';
      input.classList.add('studio-resource-original');
      const multiple = input.dataset.resourceMultiple === 'true' || (kind === 'roles' && /separados por coma|varios|m[uú]ltiples/i.test((input.closest('label')?.textContent || '') + ' ' + input.placeholder));
      const wrap = document.createElement('div');
      wrap.className = 'studio-resource-picker';
      const search = document.createElement('input');
      search.type = 'search';
      search.className = 'studio-resource-search';
      search.autocomplete = 'off';
      search.placeholder = kind === 'members' ? 'Escribe el nombre del usuario...' : 'Escribe para buscar ' + studioResourceLabel(kind) + '...';
      search.setAttribute('aria-label','Buscar ' + studioResourceLabel(kind));
      const results = document.createElement('div');
      results.className = 'studio-resource-results';
      results.hidden = true;
      const selected = document.createElement('div');
      selected.className = 'studio-resource-selected';
      selected.textContent = input.value ? 'ID guardado: ' + input.value : 'No has seleccionado ' + studioResourceLabel(kind);
      wrap.append(search,results,selected);
      input.insertAdjacentElement('beforebegin',wrap);
      let requestVersion=0;
      function updateSelected(){selected.textContent=input.value ? (multiple ? 'Elementos seleccionados: ' : 'Seleccionado: ') + input.value.split(',').filter(Boolean).length + (multiple ? '' : '') : 'No has seleccionado ' + studioResourceLabel(kind);}
      function choose(item){
        if(multiple){
          const ids=input.value.split(',').map(x=>x.trim()).filter(Boolean);
          const index=ids.indexOf(item.id);
          if(index>=0)ids.splice(index,1);else ids.push(item.id);
          input.value=ids.join(', ');
        }else{
          input.value=item.id;
          search.value=item.name;
          results.hidden=true;
        }
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
        updateSelected();
        if(multiple) search.dispatchEvent(new Event('input',{bubbles:true}));
      }
      async function loadResults(){
        const q=search.value.trim();
        if(kind==='members'&&q.length<2){results.replaceChildren();const note=document.createElement('p');note.textContent='Escribe al menos 2 letras para buscar miembros.';results.append(note);results.hidden=false;return;}
        const guildId=window.__blexCurrentGuildId;
        if(!guildId){results.textContent='Selecciona primero un servidor.';results.hidden=false;return;}
        const version=++requestVersion;
        results.replaceChildren();const loading=document.createElement('p');loading.textContent='Buscando en Discord...';results.append(loading);results.hidden=false;
        try{
          const url='/api/guild-resources?guildId='+encodeURIComponent(guildId)+'&type='+encodeURIComponent(kind)+'&q='+encodeURIComponent(q);
          const response=await fetch(url,{credentials:'same-origin',cache:'no-store'});
          const data=await response.json();
          if(version!==requestVersion)return;
          if(!response.ok)throw new Error(data.error||'No se pudieron cargar los recursos.');
          results.replaceChildren();
          if(!data.items?.length){const empty=document.createElement('p');empty.textContent='No se encontraron resultados.';results.append(empty);return;}
          data.items.forEach(item=>{
            const option=document.createElement('button');option.type='button';option.className='studio-resource-option';
            const name=document.createElement('strong');name.textContent=item.name;
            const meta=document.createElement('small');meta.textContent=item.kind+(item.username?' · @'+item.username:'');
            option.append(name,meta);
            if(multiple&&input.value.split(',').map(x=>x.trim()).includes(item.id))option.classList.add('selected');
            option.addEventListener('click',()=>choose(item));
            results.append(option);
          });
        }catch(error){if(version!==requestVersion)return;results.replaceChildren();const message=document.createElement('p');message.textContent=error.message;results.append(message);}
      }
      search.addEventListener('input',loadResults);
      search.addEventListener('focus',()=>{if(!results.childElementCount)loadResults();});
      document.addEventListener('click',event=>{if(!wrap.contains(event.target))results.hidden=true;});
      updateSelected();
    });
  }

  const studioAdminRoot=document.getElementById('server-admin-view');
  if(studioAdminRoot&&typeof MutationObserver!=='undefined'){
    const studioResourceObserver=new MutationObserver(()=>studioEnhanceResourceFields(studioAdminRoot));
    studioResourceObserver.observe(studioAdminRoot,{childList:true,subtree:true});
  }
  const suggestionsDashboard=document.getElementById('suggestions-dashboard');
  const suggestionsForm=document.getElementById('suggestions-form');
  const suggestionsDataKey=()=> 'blex-suggestions:'+ (window.__blexCurrentGuildId||'server');
  function suggestionsLoad(){
    if(!suggestionsForm)return;
    try{const data=JSON.parse(localStorage.getItem(suggestionsDataKey())||'{}');suggestionsForm.elements.enabled.checked=Boolean(data.enabled);suggestionsForm.elements.channelId.value=data.channelId||'';}catch(_){}
    const status=document.getElementById('suggestions-status');if(status)status.textContent='Borrador local. La sincronización con /suggestions requiere conectar el guardado del bot.';
  }
  function suggestionsSave(){
    const value={enabled:suggestionsForm.elements.enabled.checked,channelId:suggestionsForm.elements.channelId.value.trim()};
    localStorage.setItem(suggestionsDataKey(),JSON.stringify(value));
    const status=document.getElementById('suggestions-status');status.textContent='Guardando en My Support…';
    window.blexSyncModule('suggestions',value).then(()=>status.textContent='✓ Configuración guardada en My Support.').catch(e=>status.textContent='Borrador local guardado; no se pudo aplicar: '+e.message);
  }
  function suggestionsShowSection(section){
    document.querySelectorAll('[data-suggestions-section]').forEach(b=>b.classList.toggle('active',b.dataset.suggestionsSection===section));
    document.getElementById('suggestions-settings-view').hidden=section!=='settings';
    document.getElementById('suggestions-proposals-view').hidden=section!=='proposals';
  }
  if(suggestionsForm){
    suggestionsLoad();
    suggestionsForm.addEventListener('input',suggestionsSave);
    suggestionsForm.addEventListener('change',suggestionsSave);
    suggestionsForm.addEventListener('submit',event=>{event.preventDefault();suggestionsSave();if(window.blexNotify)window.blexNotify('Configuración guardada','El borrador de Sugerencias se guardó en este navegador.');});
    document.querySelectorAll('[data-suggestions-section]').forEach(b=>b.addEventListener('click',()=>suggestionsShowSection(b.dataset.suggestionsSection)));
  }

  const moderationDashboard=document.getElementById('moderation-dashboard');
  const moderationForm=document.getElementById('moderation-form');
  const moderationDataKey=()=> 'blex-moderation:'+ (window.__blexCurrentGuildId||'server');
  const moderationSections={
    antispam:{icon:'🛡️',title:'Anti-Spam',description:'Configuración del sistema existente /anti-spam.',fields:[
      {name:'enabled',label:'Activar Anti-Spam',type:'checkbox',value:true},
      {name:'messageLimit',label:'Cantidad de mensajes para detectar spam',type:'number',value:5,min:2,max:30},
      {name:'timeWindow',label:'Intervalo de detección (segundos)',type:'number',value:5,min:1,max:60},
      {name:'action',label:'Acción',type:'select',options:['Avisar','Eliminar mensajes','Timeout'],value:'Avisar'},
      {name:'logChannel',label:'Canal de registro',type:'resource',resource:'channels'}
    ]},
    antimention:{icon:'📣',title:'Anti-Menciones',description:'Configuración del sistema existente /anti-mention.',fields:[
      {name:'enabled',label:'Activar Anti-Menciones',type:'checkbox',value:true},
      {name:'mentionLimit',label:'Cantidad máxima de menciones',type:'number',value:5,min:2,max:50},
      {name:'timeWindow',label:'Intervalo de detección (segundos)',type:'number',value:5,min:1,max:60},
      {name:'action',label:'Acción',type:'select',options:['Avisar','Eliminar mensajes','Timeout'],value:'Avisar'},
      {name:'logChannel',label:'Canal de registro',type:'resource',resource:'channels'},
      {name:'excludedRoles',label:'Roles excluidos (puedes seleccionar varios)',type:'resource',resource:'roles',multiple:true}
    ]},
    audit:{icon:'📜',title:'Auditoría',description:'Administración del sistema existente /auditoria.',fields:[
      {name:'enabled',label:'Activar auditoría',type:'checkbox',value:true},
      {name:'channel',label:'Canal donde se registrarán los eventos',type:'resource',resource:'channels'}
    ]},
    permissions:{icon:'🔐',title:'Permisos',description:'Gestión de permisos del bot mediante el sistema existente /permisos.',fields:[
      {name:'enabled',label:'Activar gestión de permisos',type:'checkbox',value:true},
      {name:'authorizedRoles',label:'Roles autorizados (puedes seleccionar varios)',type:'resource',resource:'roles',multiple:true},
      {name:'authorizedMembers',label:'Usuarios autorizados (busca por nombre)',type:'resource',resource:'members',multiple:true}
    ]}
  };
  let moderationCurrent='antispam';
  let moderationData={};
  function moderationLoad(){
    try{moderationData=JSON.parse(localStorage.getItem(moderationDataKey())||'{}')||{};}catch(_){moderationData={};}
    moderationRender(moderationCurrent);
  }
  function moderationPersist(){
    try{localStorage.setItem(moderationDataKey(),JSON.stringify(moderationData));const status=document.getElementById('moderation-status');if(status)status.textContent='Guardando en My Support…';window.blexSyncModule('moderation',moderationData).then(()=>{if(status)status.textContent='✓ Moderación guardada en My Support.';}).catch(e=>{if(status)status.textContent='Borrador local guardado; no se pudo aplicar: '+e.message;});}catch(_){}
  }
  function moderationRender(key){
    const meta=moderationSections[key];if(!meta||!moderationForm)return;
    moderationCurrent=key;
    document.querySelectorAll('[data-moderation-section]').forEach(b=>b.classList.toggle('active',b.dataset.moderationSection===key));
    document.getElementById('moderation-icon').textContent=meta.icon;
    document.getElementById('moderation-title').textContent=meta.title;
    document.getElementById('moderation-description').textContent=meta.description;
    const fields=document.getElementById('moderation-fields');fields.replaceChildren();
    const saved=moderationData[key]||{};
    meta.fields.forEach(field=>{
      const label=document.createElement('label');label.className=field.type==='checkbox'?'economy-check-field':'economy-field';
      const caption=document.createElement('span');caption.textContent=field.label;label.append(caption);
      let control;
      if(field.type==='resource'){
        control=document.createElement('input');control.type='text';control.name=field.name;control.dataset.resourceSelect=field.resource;
        if(field.multiple)control.dataset.resourceMultiple='true';
        control.placeholder=field.resource==='members'?'Buscar usuario por nombre...':'Buscar '+studioResourceLabel(field.resource)+' por nombre...';
        control.value=saved[field.name]||'';
      }else if(field.type==='select'){
        control=document.createElement('select');control.name=field.name;
        field.options.forEach(value=>{const option=document.createElement('option');option.value=value;option.textContent=value;control.append(option);});
        control.value=saved[field.name]||field.value;
      }else{
        control=document.createElement('input');control.type=field.type;control.name=field.name;
        if(field.type==='number'){control.min=String(field.min);control.max=String(field.max);}
        if(field.type==='checkbox')control.checked=saved[field.name]??field.value;else control.value=saved[field.name]??field.value;
      }
      label.append(control);fields.append(label);
    });
    fields.querySelectorAll('input,select').forEach(control=>{control.addEventListener('input',moderationSaveCurrent);control.addEventListener('change',moderationSaveCurrent);});
    studioEnhanceResourceFields(document.getElementById('server-admin-view'));
  }
  function moderationSaveCurrent(){
    if(!moderationForm)return;
    const values={};
    moderationForm.querySelectorAll('#moderation-fields input,#moderation-fields select').forEach(input=>{values[input.name]=input.type==='checkbox'?input.checked:input.value;});
    moderationData[moderationCurrent]=values;moderationPersist();
  }
  if(moderationForm){
    moderationLoad();
    document.querySelectorAll('[data-moderation-section]').forEach(b=>b.addEventListener('click',()=>moderationRender(b.dataset.moderationSection)));
    moderationForm.addEventListener('submit',event=>{event.preventDefault();moderationSaveCurrent();if(window.blexNotify)window.blexNotify('Configuración guardada','El borrador de '+moderationSections[moderationCurrent].title+' quedó guardado.');});
  }
  const economySectionInfo = {
    coins: { icon: '🪙', title: 'Monedas', description: 'Configura la moneda del servidor: nombre, símbolo y saldo inicial de los miembros.' },
    bank: { icon: '🏦', title: 'Banco', description: 'Gestiona depósitos, retiros y fondos bancarios de los miembros.' },
    payments: { icon: '💸', title: 'Pagos', description: 'Permite transferencias de monedas entre miembros y define sus condiciones.' },
    rewards: { icon: '🎁', title: 'Recompensas', description: 'Configura premios periódicos: recompensas diarias, semanales y mensuales.' },
    jobs: { icon: '💼', title: 'Trabajos', description: 'Crea trabajos, establece requisitos y define las recompensas por actividad.' },
    shop: { icon: '🛍️', title: 'Tienda', description: 'Crea artículos, establece precios y administra el catálogo de la comunidad.' },
    inventory: { icon: '🎒', title: 'Inventario', description: 'Consulta y administra los artículos que pertenecen a cada usuario.' },
    transactions: { icon: '📜', title: 'Transacciones', description: 'Revisa el historial de movimientos y operaciones económicas.' },
    ranking: { icon: '🏆', title: 'Clasificación', description: 'Consulta la tabla de miembros con mayor riqueza en el servidor.' },
    settings: { icon: '⚙️', title: 'Administración', description: 'Ajusta las opciones generales y el funcionamiento del sistema económico.' }
  };
  const economyEditor = document.getElementById('economy-editor');
  const economySaveStatus = document.getElementById('economy-save-status');
  const economySchemas = {
    coins: {
      fields: [
        ['currencyName','Nombre de la moneda','text','Monedas'],['currencySymbol','Símbolo','text','🪙'],
        ['initialBalance','Saldo inicial','number','100'],['maxCoins','Cantidad máxima por usuario','number','1000000'],
        ['economyEnabled','Activar economía','checkbox',true]
      ],
      actions: [['memberId','ID del usuario','text','ID de Discord'],['memberAmount','Cantidad','number','0'],['memberAction','Operación','select',['Añadir','Retirar','Establecer saldo']]]
    },
    bank: {fields:[
      ['bankEnabled','Activar banco','checkbox',true],['depositMin','Depósito mínimo','number','1'],
      ['depositMax','Depósito máximo','number','10000'],['withdrawMin','Retiro mínimo','number','1'],
      ['withdrawMax','Retiro máximo','number','10000'],['bankCapacity','Capacidad máxima del banco','number','50000']
    ]},
    payments:{fields:[
      ['paymentsEnabled','Activar transferencias','checkbox',true],['paymentMin','Cantidad mínima','number','1'],
      ['paymentMax','Cantidad máxima','number','10000'],['paymentTax','Impuesto por transferencia (%)','number','0']
    ]},
    rewards:{fields:[
      ['dailyReward','Recompensa diaria','number','100'],['weeklyReward','Recompensa semanal','number','500'],
      ['monthlyReward','Recompensa mensual','number','2000'],['rewardCooldown','Tiempo de espera (horas)','number','24'],
      ['randomRewards','Activar recompensas aleatorias','checkbox',false],['randomMin','Recompensa aleatoria mínima','number','10'],
      ['randomMax','Recompensa aleatoria máxima','number','250']
    ]},
    jobs:{fields:[
      ['jobName','Nombre del trabajo','text','Minero'],['jobDescription','Descripción','text','Extrae recursos para la comunidad'],
      ['jobSalary','Salario','number','150'],['jobCooldown','Tiempo de espera (minutos)','number','60'],
      ['jobRequirement','Requisito para acceder','text','Ninguno'],['jobEnabled','Trabajo activo','checkbox',true]
    ],collection:'jobs',addLabel:'Crear trabajo'},
    shop:{fields:[
      ['itemName','Nombre del artículo','text','Caja misteriosa'],['itemDescription','Descripción','text','Artículo especial'],
      ['itemPrice','Precio','number','250'],['itemStock','Existencias (−1 = ilimitadas)','number','-1'],
      ['itemPurchaseLimit','Límite de compra por usuario','number','1'],['itemEnabled','Artículo activo','checkbox',true]
    ],collection:'items',addLabel:'Crear artículo'},
    inventory:{fields:[
      ['inventoryUser','ID del usuario','text','ID de Discord'],['inventoryItem','Artículo','text','Nombre del artículo'],
      ['inventoryAmount','Cantidad','number','1'],['inventoryAction','Operación','select',['Consultar','Añadir','Retirar']]
    ]},
    transactions:{fields:[
      ['transactionUser','Filtrar por ID de usuario','text','ID de Discord'],
      ['transactionType','Tipo de movimiento','select',['Todos','Transferencias','Depósitos','Retiros','Compras','Ventas','Recompensas']]
    ]},
    ranking:{fields:[
      ['rankingLimit','Usuarios en clasificación','select',['10','25','50','100']],
      ['rankingShowBank','Mostrar dinero del banco','checkbox',true],['rankingAuto','Actualizar automáticamente','checkbox',true]
    ]},
    settings:{fields:[
      ['adminRole','Rol administrador (ID)','text','ID del rol de Discord'],
      ['allowManagers','Permitir gestión a administradores del servidor','checkbox',true],
      ['confirmReset','Exigir confirmación para reiniciar saldos','checkbox',true]
    ],actions:[['adminUser','ID del usuario','text','ID de Discord'],['adminAmount','Cantidad','number','0'],['adminAction','Operación','select',['Añadir monedas','Retirar monedas','Modificar saldo','Reiniciar saldo']]]}
  };
  let economyCurrentKey = 'coins';
  let economyData = {};
  function economyStorageKey() {
    return 'blex-economy-draft:' + (window.__blexCurrentGuildId || 'server');
  }
  function loadEconomyDraft() {
    try { economyData = JSON.parse(localStorage.getItem(economyStorageKey()) || '{}') || {}; }
    catch (_) { economyData = {}; }
  }
  function saveEconomyDraft() {
    try {
      localStorage.setItem(economyStorageKey(), JSON.stringify(economyData));
      economySaveStatus.textContent = 'Guardando en My Support…';
      economySaveStatus.dataset.state = 'saving';
      window.blexSyncModule('economy', economyData).then(()=>{economySaveStatus.textContent='✓ Configuración guardada en My Support.';economySaveStatus.dataset.state='saved';}).catch(e=>{economySaveStatus.textContent='Borrador local guardado; no se pudo aplicar: '+e.message;economySaveStatus.dataset.state='error';});
      window.blexNotify('Cambio guardado', 'Enviando los ajustes a My Support.');
    } catch (_) {
      economySaveStatus.textContent = 'No se pudo guardar. Comprueba el espacio disponible del navegador.';
      economySaveStatus.dataset.state = 'error';
      window.blexNotify('No se pudo guardar', 'Comprueba el espacio disponible del navegador.', 'error');
    }
  }
  function makeEconomyField(field, saved) {
    const [key,label,type,placeholder] = field;
    const wrap = document.createElement('label');
    wrap.className = 'economy-field' + (type === 'checkbox' ? ' economy-check-field' : '');
    const caption = document.createElement('span');
    caption.textContent = label;
    let input;
    if (type === 'select') {
      input = document.createElement('select');
      placeholder.forEach(option => {
        const opt = document.createElement('option'); opt.value = option; opt.textContent = option; input.appendChild(opt);
      });
    } else {
      input = document.createElement('input'); input.type = type;
      if (type === 'number') { input.min = '0'; input.step = '1'; }
      if (type === 'checkbox') input.checked = saved ?? Boolean(placeholder);
      else input.placeholder = placeholder;
    }
    input.dataset.economyField = key;
    if (type !== 'checkbox') input.value = saved ?? (type === 'select' ? placeholder[0] : placeholder);
    // Fuerza el tema oscuro desde el propio control para evitar fondos blancos del navegador.
    if (type !== 'checkbox') {
      input.style.setProperty('color-scheme', 'dark');
      input.style.setProperty('background-color', '#0b1020', 'important');
      input.style.setProperty('background-image', 'linear-gradient(180deg,#10172e,#090e1e)', 'important');
      input.style.setProperty('color', '#f5f3ff', 'important');
      input.style.setProperty('border', '1px solid #594786', 'important');
      input.style.setProperty('border-radius', '10px');
      input.style.setProperty('min-height', '43px');
      input.style.setProperty('padding', '10px 12px');
      input.style.setProperty('width', '100%');
      input.style.setProperty('box-sizing', 'border-box');
      input.style.setProperty('-webkit-text-fill-color', '#f5f3ff');
      if (type === 'select') {
        input.querySelectorAll('option').forEach(option => {
          option.style.setProperty('background-color', '#0b1020', 'important');
          option.style.setProperty('color', '#f5f3ff', 'important');
        });
      }
    }
    wrap.append(caption,input);
    return wrap;
  }
  function renderEconomyCollection(key) {
    const list = document.createElement('div'); list.className = 'economy-record-list';
    const records = Array.isArray(economyData[key]) ? economyData[key] : [];
    if (!records.length) {
      const empty = document.createElement('p'); empty.className = 'economy-empty'; empty.textContent = 'Todavía no hay registros creados.'; list.appendChild(empty);
    }
    records.forEach((record,index) => {
      const row = document.createElement('article'); row.className = 'economy-record';
      const info = document.createElement('div');
      const name = document.createElement('strong'); name.textContent = record.name || 'Sin nombre';
      const meta = document.createElement('small'); meta.textContent = record.detail || '';
      info.append(name,meta);
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'economy-remove'; remove.textContent = 'Eliminar';
      remove.addEventListener('click',()=>{ economyData[key].splice(index,1); saveEconomyDraft(); renderEconomySection(economyCurrentKey); });
      row.append(info,remove); list.appendChild(row);
    });
    return list;
  }
  function economyReadForm(form) {
    const values={};
    form.querySelectorAll('[data-economy-field]').forEach(input=>{
      values[input.dataset.economyField]=input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value||0):input.value;
    });
    return values;
  }
  function economyCard(title,description) {
    const card=document.createElement('section');card.className='economy-action-form economy-action-card';
    const head=document.createElement('div');head.className='economy-form-heading';
    const h=document.createElement('h4');h.textContent=title;
    const p=document.createElement('p');p.textContent=description;
    head.append(h,p);card.append(head);return card;
  }
  function economyButton(label,handler,secondary=false) {
    const b=document.createElement('button');b.type='button';b.className=secondary?'economy-secondary-action':'economy-primary-action';b.textContent=label;b.addEventListener('click',handler);return b;
  }
  function economyRows(key,emptyText) {
    const list=document.createElement('div');list.className='economy-record-list';
    const records=Array.isArray(economyData[key])?economyData[key]:[];
    if(!records.length){const p=document.createElement('p');p.className='economy-empty';p.textContent=emptyText;list.append(p);}
    records.forEach((record,index)=>{
      const row=document.createElement('article');row.className='economy-record';
      const info=document.createElement('div');const name=document.createElement('strong');name.textContent=record.name||record.user||record.type||'Registro';
      const meta=document.createElement('small');meta.textContent=record.detail||record.description||record.createdAt||'';
      info.append(name,meta);
      const remove=economyButton('Eliminar',()=>{economyData[key].splice(index,1);saveEconomyDraft();renderEconomySection(economyCurrentKey);},true);remove.classList.add('economy-remove');
      row.append(info,remove);list.append(row);
    });
    return list;
  }
  function renderEconomySection(key) {
    const section=economySectionInfo[key],schema=economySchemas[key];
    if(!section||!schema||!economyEditor)return;
    economyCurrentKey=key;
    const saved=economyData[key]||{};
    economyEditor.replaceChildren();
    const panelHead=document.createElement('div');panelHead.className='economy-panel-heading';
    const panelIcon=document.createElement('span');panelIcon.className='economy-panel-icon';panelIcon.textContent=section.icon;
    const panelCopy=document.createElement('div');const eyebrow=document.createElement('span');eyebrow.textContent='CONTROL DE ECONOMÍA';
    const panelTitle=document.createElement('h4');panelTitle.textContent=section.title;
    const panelDesc=document.createElement('p');panelDesc.textContent=section.description;
    panelCopy.append(eyebrow,panelTitle,panelDesc);panelHead.append(panelIcon,panelCopy);economyEditor.append(panelHead);

    const form=document.createElement('form');form.className='economy-settings-form';
    const formHead=document.createElement('div');formHead.className='economy-form-heading';
    const formTitle=document.createElement('h4');formTitle.textContent='Configuración principal';
    const formHint=document.createElement('p');formHint.textContent='Define las reglas y límites de este sistema para tu servidor.';
    formHead.append(formTitle,formHint);form.append(formHead);
    const grid=document.createElement('div');grid.className='economy-fields-grid';
    schema.fields.forEach(field=>grid.append(makeEconomyField(field,saved[field[0]])));
    form.append(grid);
    // Autoguardado local: conserva los cambios mientras el usuario edita los campos.
    let economyAutosaveTimer;
    const autosaveForm = () => {
      economyData[key]={...(economyData[key]||{}),...economyReadForm(form)};
      economySaveStatus.textContent='Guardando cambios…';
      economySaveStatus.dataset.state='saving';
      clearTimeout(economyAutosaveTimer);
      economyAutosaveTimer=setTimeout(saveEconomyDraft,800);
    };
    form.addEventListener('input',autosaveForm);
    form.addEventListener('change',()=>{
      autosaveForm();
      clearTimeout(economyAutosaveTimer);
      saveEconomyDraft();
    });
    form.append(economyButton('Guardar configuración',()=>form.requestSubmit()));
    form.addEventListener('submit',event=>{
      event.preventDefault();
      clearTimeout(economyAutosaveTimer);
      economyData[key]={...(economyData[key]||{}),...economyReadForm(form)};
      saveEconomyDraft();
      economySaveStatus.textContent='Configuración guardada automáticamente en este navegador. Todavía no se aplica al bot.';
    });
    economyEditor.append(form);

    if(schema.actions){
      const action=economyCard(key==='coins'?'Gestión manual de saldo':key==='settings'?'Operaciones administrativas':'Registrar operación',
        key==='coins'?'Añade, retira o establece el saldo de un miembro. Se guardará como registro local.':'Prepara una operación administrativa para revisión. No modifica datos reales de Discord.');
      const actionForm=document.createElement('form');actionForm.className='economy-fields-grid';
      schema.actions.forEach(field=>actionForm.append(makeEconomyField(field)));
      const submit=economyButton('Registrar operación',()=>actionForm.requestSubmit());action.append(actionForm,submit);
      actionForm.addEventListener('submit',event=>{
        event.preventDefault();const values=economyReadForm(actionForm);
        const user=values.memberId||values.adminUser||'Usuario sin ID';
        if((key==='coins'||key==='settings')&&(!values.memberId&&!values.adminUser)){economySaveStatus.textContent='Introduce el ID del usuario.';return;}
        if(Number(values.memberAmount??values.adminAmount??0)<0){economySaveStatus.textContent='La cantidad no puede ser negativa.';return;}
        if(key==='settings'&&values.adminAction==='Reiniciar saldo'&&!window.confirm('¿Confirmas registrar esta solicitud de reinicio?'))return;
        const logKey='economyOperations';
        economyData[logKey]=[...(economyData[logKey]||[]),{user,type:values.memberAction||values.adminAction||'Operación',detail:'Cantidad: '+(values.memberAmount??values.adminAmount??0),...values,createdAt:new Date().toLocaleString('es-CO')}];
        saveEconomyDraft();actionForm.reset();renderEconomySection(key);
      });
      economyEditor.append(action);
    }

    if(schema.collection){
      const title=document.createElement('h4');title.textContent=key==='jobs'?'Trabajos disponibles':'Catálogo de la tienda';economyEditor.append(title);
      const list=economyRows(schema.collection,'Todavía no has creado registros.');
      const add=economyButton(schema.addLabel,()=>{
        const values=economyReadForm(form);const name=key==='jobs'?values.jobName:values.itemName;
        if(!name){economySaveStatus.textContent='Escribe un nombre antes de crear el registro.';return;}
        const detail=key==='jobs'?'Salario: '+values.jobSalary+' · '+(values.jobDescription||''): 'Precio: '+values.itemPrice+' · Stock: '+values.itemStock;
        economyData[schema.collection]=[...(economyData[schema.collection]||[]),{name,detail,values}];saveEconomyDraft();renderEconomySection(key);
      },true);
      economyEditor.append(list,add);
    }

    if(key==='inventory'){
      const card=economyCard('Administrar inventario','Consulta, añade o retira artículos en el registro local de este panel.');
      const invForm=document.createElement('form');invForm.className='economy-fields-grid';
      schema.fields.forEach(field=>invForm.append(makeEconomyField(field)));
      const run=economyButton('Ejecutar operación',()=>invForm.requestSubmit());card.append(invForm,run);
      invForm.addEventListener('submit',event=>{
        event.preventDefault();const v=economyReadForm(invForm);
        if(!v.inventoryUser||!v.inventoryItem||v.inventoryAmount<1){economySaveStatus.textContent='Completa usuario, artículo y una cantidad válida.';return;}
        const rows=economyData.inventoryRecords||[];const found=rows.find(x=>x.user===v.inventoryUser&&x.name===v.inventoryItem);
        if(v.inventoryAction==='Añadir'){if(found)found.amount+=v.inventoryAmount;else rows.push({user:v.inventoryUser,name:v.inventoryItem,amount:v.inventoryAmount});}
        if(v.inventoryAction==='Retirar'&&found){found.amount=Math.max(0,found.amount-v.inventoryAmount);}
        if(v.inventoryAction==='Consultar'){economySaveStatus.textContent=found?'Cantidad registrada: '+found.amount:'No hay registro para ese usuario y artículo.';return;}
        economyData.inventoryRecords=rows.filter(x=>x.amount>0);saveEconomyDraft();renderEconomySection(key);
      });
      card.append(economyRows('inventoryRecords','No hay artículos registrados en este borrador.'));economyEditor.append(card);
    }
    if(key==='transactions'){
      const card=economyCard('Historial de movimientos','Movimientos generados desde las operaciones de este panel.');
      const filter=document.createElement('input');filter.type='search';filter.placeholder='Filtrar por ID de usuario';filter.className='economy-filter-input';
      const results=document.createElement('div');results.className='economy-record-list';
      const render=()=>{results.replaceChildren();const query=filter.value.trim().toLowerCase();const rows=(economyData.economyOperations||[]).filter(x=>!query||String(x.user||'').toLowerCase().includes(query));
        if(!rows.length){const p=document.createElement('p');p.className='economy-empty';p.textContent='No hay movimientos locales que coincidan.';results.append(p);}
        rows.slice().reverse().forEach(x=>{const row=document.createElement('article');row.className='economy-record';const d=document.createElement('div');const h=document.createElement('strong');h.textContent=x.type+' · '+x.user;const sm=document.createElement('small');sm.textContent=(x.detail||'')+' · '+(x.createdAt||'');d.append(h,sm);row.append(d);results.append(row);});
      };filter.addEventListener('input',render);render();card.append(filter,results);economyEditor.append(card);
    }
    if(key==='ranking'){
      const card=economyCard('Vista previa de clasificación','La tabla real se calculará cuando el bot comparta los saldos del servidor.');
      const p=document.createElement('p');p.className='economy-inline-note';p.textContent='La configuración de cantidad de puestos y visualización del banco queda guardada. No se inventan posiciones ni saldos.';card.append(p);economyEditor.append(card);
    }
    if(key==='settings'){
      const card=economyCard('Resumen de administración','Actividad registrada en este navegador para este servidor.');
      const operations=economyData.economyOperations||[];
      const p=document.createElement('p');p.className='economy-inline-note';p.textContent='Operaciones locales registradas: '+operations.length+'. Reinicios y cambios de saldo requieren validación del bot y permisos en Discord.';card.append(p);
      card.append(economyRows('economyOperations','Aún no hay operaciones registradas.'));economyEditor.append(card);
    }
    if(key==='bank'||key==='payments'||key==='rewards'){
      const keyName=key==='bank'?'Operaciones bancarias':key==='payments'?'Registro de transferencias':'Recompensas configuradas';
      const desc=key==='bank'?'Configura límites; los depósitos y retiros reales se ejecutarán desde el bot.':key==='payments'?'Los límites e impuestos se guardan como reglas pendientes de conexión.':'Define cantidades y tiempos de entrega para el sistema de recompensas.';
      const card=economyCard(keyName,desc);
      const note=document.createElement('p');note.className='economy-inline-note';note.textContent='Este panel conserva los ajustes localmente. La ejecución y consulta de datos reales requiere conectar la API de My Support.';card.append(note);economyEditor.append(card);
    }
  }
  function selectEconomySection(key, button) {
    const section = economySectionInfo[key];
    if (!section) return;
    document.querySelectorAll('[data-economy-section]').forEach(item => item.classList.toggle('active', item === button));
    document.getElementById('economy-detail-icon').textContent = section.icon;
    document.getElementById('economy-detail-title').textContent = section.title;
    document.getElementById('economy-detail-description').textContent = section.description;
    renderEconomySection(key);
  }
  const levelsSectionInfo = {
    xp:{icon:'✨',title:'Experiencia XP',description:'Controla cómo los miembros consiguen experiencia en tu servidor.'},
    levels:{icon:'📈',title:'Niveles',description:'Personaliza la progresión, dificultad y administración de niveles.'},
    ranks:{icon:'🏅',title:'Rangos',description:'Crea rangos con nombres, colores e insignias personalizadas.'},
    rewards:{icon:'🎁',title:'Recompensas por nivel',description:'Define premios que se entregan al alcanzar niveles concretos.'},
    roles:{icon:'🎭',title:'Roles por nivel',description:'Configura roles automáticos según el nivel de cada miembro.'},
    card:{icon:'🪪',title:'Tarjeta de perfil',description:'Personaliza la apariencia de la tarjeta de progreso.'},
    leaderboard:{icon:'🏆',title:'Clasificación',description:'Configura el ranking de los miembros más activos.'},
    achievements:{icon:'🌟',title:'Logros',description:'Crea objetivos y recompensas para los miembros.'},
    notifications:{icon:'🔔',title:'Canales y notificaciones',description:'Configura los anuncios de subida de nivel.'},
    admin:{icon:'⚙️',title:'Administración',description:'Gestiona el progreso y las herramientas administrativas.'}
  };
  const levelsSchemas = {
    xp:{fields:[
      ['xpEnabled','Activar sistema XP','checkbox',true],['xpMin','XP mínimo por mensaje','number','15'],['xpMax','XP máximo por mensaje','number','25'],
      ['xpCooldown','Espera entre ganancias (segundos)','number','60'],['xpMessagesEnabled','XP por mensajes','checkbox',true],
      ['xpVoiceEnabled','XP por actividad de voz','checkbox',false],['xpVoiceAmount','XP por intervalo de voz','number','10'],
      ['xpVoiceInterval','Intervalo de voz (minutos)','number','5'],['xpExcludedChannels','Canales excluidos (IDs separados por coma)','text','IDs de canales'],
      ['xpExcludedRoles','Roles excluidos (IDs separados por coma)','text','IDs de roles'],['xpAntiSpam','Protección contra XP por spam','checkbox',true]
    ]},
    levels:{fields:[
      ['xpBase','XP necesaria para el primer nivel','number','100'],['xpCurve','Curva de dificultad','select',['Lineal','Progresiva','Exponencial','Personalizada']],
      ['xpCurveFactor','Factor de dificultad','number','1.5'],['xpMaxLevel','Nivel máximo','number','1000'],
      ['levelLookupUser','Consultar usuario (ID)','text','ID de Discord'],['levelManualAction','Operación manual','select',['Consultar','Añadir XP','Retirar XP','Establecer XP','Establecer nivel']],
      ['levelManualAmount','Cantidad de XP o nivel','number','0']
    ]},
    ranks:{fields:[['rankName','Nombre del rango','text','Novato'],['rankLevel','Nivel requerido','number','5'],['rankColor','Color del rango (HEX)','text','#8B5CF6'],['rankBadge','Insignia / emoji','text','⭐']],collection:'levelRanks',addLabel:'Crear rango'},
    rewards:{fields:[['rewardLevel','Nivel requerido','number','10'],['rewardType','Tipo de recompensa','select',['Monedas','Rol de Discord','Texto / beneficio']],['rewardAmount','Cantidad de monedas','number','100'],['rewardRoleId','ID del rol (si corresponde)','text','ID de Discord'],['rewardDescription','Descripción','text','Recompensa por alcanzar el nivel'],['rewardUnique','Entregar una sola vez','checkbox',true]],collection:'levelRewards',addLabel:'Crear recompensa'},
    roles:{fields:[['levelRoleLevel','Nivel requerido','number','10'],['levelRoleId','ID del rol de Discord','text','ID del rol'],['levelRoleRemovePrevious','Retirar roles de niveles anteriores','checkbox',true],['levelRoleEnabled','Asignación automática activa','checkbox',true]],collection:'levelRoles',addLabel:'Añadir regla de rol'},
    card:{fields:[['rankCardBackground','URL de imagen de fondo','text','https://...'],['rankCardBarColor','Color de barra XP (HEX)','text','#8B5CF6'],['rankCardTextColor','Color del texto (HEX)','text','#FFFFFF'],['rankCardShowAvatar','Mostrar avatar','checkbox',true],['rankCardShowLevel','Mostrar nivel actual','checkbox',true],['rankCardShowXP','Mostrar XP acumulada','checkbox',true],['rankCardShowPosition','Mostrar posición en ranking','checkbox',true]]},
    leaderboard:{fields:[['leaderboardType','Ordenar clasificación por','select',['Nivel','XP total']],['leaderboardLimit','Cantidad de miembros','select',['10','25','50','100']],['leaderboardAuto','Actualizar automáticamente','checkbox',true],['leaderboardShowXP','Mostrar XP junto al nivel','checkbox',true]]},
    achievements:{fields:[['achievementName','Nombre del logro','text','Constancia'],['achievementDescription','Descripción','text','Participa en la comunidad'],['achievementRequirement','Requisito','select',['Mensajes enviados','Nivel alcanzado','Tiempo en voz','XP acumulada']],['achievementTarget','Cantidad requerida','number','100'],['achievementReward','Recompensa','text','Insignia especial'],['achievementEnabled','Logro activo','checkbox',true]],collection:'levelAchievements',addLabel:'Crear logro'},
    notifications:{fields:[['levelUpEnabled','Activar notificaciones de nivel','checkbox',true],['levelUpChannel','Canal de anuncios (ID)','text','ID del canal'],['levelUpMessage','Mensaje personalizado','text','¡{user} ha alcanzado el nivel {level}!'],['levelUpMention','Mencionar al usuario','checkbox',true],['levelUpExcludedChannels','Excluir canales (IDs separados por coma)','text','IDs de canales']]},
    admin:{fields:[['levelsAdminRole','Rol con permisos de administración (ID)','text','ID del rol'],['levelsAllowAdmins','Permitir administradores del servidor','checkbox',true],['levelsConfirmReset','Pedir confirmación antes de reiniciar','checkbox',true],['levelsAdminUser','Usuario para consultar o modificar (ID)','text','ID de Discord'],['levelsAdminAction','Operación administrativa','select',['Consultar progreso','Añadir XP','Retirar XP','Establecer nivel','Reiniciar progreso']],['levelsAdminAmount','Cantidad / nivel','number','0']]}
  };
  let levelsCurrentKey='xp';
  let levelsData={};
  const levelsEditor=document.getElementById('levels-editor');
  const levelsSaveStatus=document.getElementById('levels-save-status');
  function levelsStorageKey(){return 'blex-levels-draft:'+(window.__blexCurrentGuildId||'server');}
  function loadLevelsDraft(){try{levelsData=JSON.parse(localStorage.getItem(levelsStorageKey())||'{}')||{};}catch(_){levelsData={};}}
  function saveLevelsDraft(){
    try{localStorage.setItem(levelsStorageKey(),JSON.stringify(levelsData));levelsSaveStatus.textContent='Guardando en My Support…';levelsSaveStatus.dataset.state='saving';window.blexNotify('Cambio guardado','Enviando los ajustes a My Support.');window.blexSyncModule('levels',levelsData).then(()=>{levelsSaveStatus.textContent='✓ Configuración guardada en My Support.';levelsSaveStatus.dataset.state='saved';}).catch(e=>{levelsSaveStatus.textContent='Borrador local guardado; no se pudo aplicar: '+e.message;levelsSaveStatus.dataset.state='error';});}
    catch(_){levelsSaveStatus.textContent='No se pudo guardar el borrador en este navegador.';levelsSaveStatus.dataset.state='error';window.blexNotify('No se pudo guardar','Comprueba el espacio disponible del navegador.','error');}
  }
  function renderLevelsSection(key){
    const section=levelsSectionInfo[key],schema=levelsSchemas[key];if(!section||!schema||!levelsEditor)return;
    levelsCurrentKey=key;const saved=levelsData[key]||{};levelsEditor.replaceChildren();
    const head=document.createElement('div');head.className='economy-panel-heading';
    const ico=document.createElement('span');ico.className='economy-panel-icon';ico.textContent=section.icon;
    const copy=document.createElement('div');const eyebrow=document.createElement('span');eyebrow.textContent='CONTROL DE PROGRESIÓN';
    const title=document.createElement('h4');title.textContent=section.title;const desc=document.createElement('p');desc.textContent=section.description;
    copy.append(eyebrow,title,desc);head.append(ico,copy);levelsEditor.append(head);
    const form=document.createElement('form');form.className='economy-settings-form';
    const formHead=document.createElement('div');formHead.className='economy-form-heading';const formTitle=document.createElement('h4');formTitle.textContent='Configuración principal';
    const hint=document.createElement('p');hint.textContent='Los campos se guardan automáticamente como borrador para este servidor.';
    formHead.append(formTitle,hint);form.append(formHead);
    const grid=document.createElement('div');grid.className='economy-fields-grid';schema.fields.forEach(field=>grid.append(makeEconomyField(field,saved[field[0]])));form.append(grid);
    const read=()=>economyReadForm(form);
    let timer;const autosave=()=>{levelsData[key]={...(levelsData[key]||{}),...read()};levelsSaveStatus.textContent='Guardando cambios…';clearTimeout(timer);timer=setTimeout(saveLevelsDraft,800);};
    form.addEventListener('input',autosave);form.addEventListener('change',()=>{autosave();clearTimeout(timer);saveLevelsDraft();});
    form.append(economyButton('Guardar configuración',()=>form.requestSubmit()));
    form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);levelsData[key]={...(levelsData[key]||{}),...read()};saveLevelsDraft();});
    levelsEditor.append(form);
    if(schema.collection){
      const card=economyCard('Registros configurados','Elementos guardados en el borrador de este servidor.');
      const list=document.createElement('div');list.className='economy-record-list';
      const levelRecords=Array.isArray(levelsData[schema.collection])?levelsData[schema.collection]:[];
      if(!levelRecords.length){const empty=document.createElement('p');empty.className='economy-empty';empty.textContent='Todavía no has creado elementos.';list.append(empty);}
      levelRecords.forEach((record,index)=>{const row=document.createElement('article');row.className='economy-record';const info=document.createElement('div');const name=document.createElement('strong');name.textContent=record.name||'Registro';const meta=document.createElement('small');meta.textContent=record.detail||'';info.append(name,meta);const remove=economyButton('Eliminar',()=>{levelsData[schema.collection].splice(index,1);saveLevelsDraft();renderLevelsSection(key);},true);remove.classList.add('economy-remove');row.append(info,remove);list.append(row);});
      const add=economyButton(schema.addLabel,()=>{
        const values=read();
        const name=values.rankName||values.rewardDescription||values.levelRoleId||values.achievementName||'Registro';
        if((key==='ranks'&&!values.rankName)||(key==='roles'&&!values.levelRoleId)||(key==='achievements'&&!values.achievementName)){levelsSaveStatus.textContent='Completa el nombre o ID requerido antes de añadir.';return;}
        const detail=key==='ranks'?'Nivel '+values.rankLevel+' · '+values.rankColor:key==='rewards'?'Nivel '+values.rewardLevel+' · '+values.rewardType:key==='roles'?'Nivel '+values.levelRoleLevel+' · Rol '+values.levelRoleId:'Requisito: '+values.achievementTarget+' · '+values.achievementRequirement;
        levelsData[schema.collection]=[...(levelsData[schema.collection]||[]),{name,detail,values}];saveLevelsDraft();renderLevelsSection(key);
      },true);
      card.append(list,add);levelsEditor.append(card);
    }
    if(key==='levels'||key==='admin'){
      const card=economyCard(key==='levels'?'Consulta y ajustes manuales':'Herramientas administrativas','Estas acciones se registran como solicitudes locales; no modifican usuarios reales de Discord.');
      const note=document.createElement('p');note.className='economy-inline-note';
      note.textContent=key==='levels'?'Introduce un ID de usuario y selecciona una operación para preparar una consulta o ajuste.':'Las consultas, modificaciones y reinicios requieren conexión con el bot y permisos verificados.';
      card.append(note);
      const action=economyButton('Registrar solicitud',()=>{
        const values=read();if(key==='levels'&&!values.levelLookupUser){levelsSaveStatus.textContent='Introduce el ID del usuario.';return;}
        if(key==='admin'&&!values.levelsAdminUser){levelsSaveStatus.textContent='Introduce el ID del usuario.';return;}
        if(key==='admin'&&values.levelsAdminAction==='Reiniciar progreso'&& !window.confirm('¿Confirmas registrar la solicitud de reinicio de progreso?'))return;
        levelsData.levelAdminLog=[...(levelsData.levelAdminLog||[]),{user:values.levelLookupUser||values.levelsAdminUser,action:values.levelManualAction||values.levelsAdminAction,amount:values.levelManualAmount??values.levelsAdminAmount??0,createdAt:new Date().toLocaleString('es-CO')}];
        saveLevelsDraft();renderLevelsSection(key);
      });
      card.append(action);levelsEditor.append(card);
      if(key==='admin'){const summary=document.createElement('p');summary.className='economy-inline-note';summary.textContent='Solicitudes registradas en este navegador: '+(levelsData.levelAdminLog||[]).length;card.append(summary);}
    }
    const note=document.createElement('p');note.className='economy-inline-note';note.textContent='Importante: este dashboard prepara y conserva la configuración localmente. La entrega real de XP, roles, recompensas, logros y rankings necesita integración con la API y la base de datos del bot My Support.';
    levelsEditor.append(note);
  }
  function selectLevelsSection(key,button){
    const section=levelsSectionInfo[key];if(!section)return;
    document.querySelectorAll('[data-levels-section]').forEach(item=>item.classList.toggle('active',item===button));
    document.getElementById('levels-detail-icon').textContent=section.icon;
    document.getElementById('levels-detail-title').textContent=section.title;
    document.getElementById('levels-detail-description').textContent=section.description;
    renderLevelsSection(key);
  }
  loadLevelsDraft();
  renderLevelsSection('xp');
  document.querySelectorAll('[data-levels-section]').forEach(button=>button.addEventListener('click',()=>selectLevelsSection(button.dataset.levelsSection,button)));

  loadEconomyDraft();
  renderEconomySection('coins');
  document.querySelectorAll('[data-economy-section]').forEach(button => {
    button.addEventListener('click', () => selectEconomySection(button.dataset.economySection, button));
  });
  document.querySelectorAll('[data-server-module]').forEach(button => {
    button.addEventListener('click', () => {
      const module = serverModuleInfo[button.dataset.serverModule];
      if (!module) return;
      document.querySelectorAll('[data-server-module]').forEach(item => item.classList.toggle('active', item === button));
      document.getElementById('server-module-icon').textContent = module.icon;
      document.getElementById('server-module-title').textContent = module.title;
      document.getElementById('server-module-description').textContent = module.description;
      const isEconomy = button.dataset.serverModule === 'economy';
      const isLevels = button.dataset.serverModule === 'levels';
      const isReactionRoles = button.dataset.serverModule === 'reactionroles';
      const isGiveaways = button.dataset.serverModule === 'giveaways';
      const isWelcome = button.dataset.serverModule === 'welcome';
      const isSuggestions = button.dataset.serverModule === 'suggestions';
      const isModeration = button.dataset.serverModule === 'moderation';
      const reactionRolesDashboard = document.getElementById('reactionroles-dashboard');
      const giveawaysDashboard = document.getElementById('giveaways-dashboard');
      const welcomeDashboard = document.getElementById('welcome-dashboard');
      welcomeDashboard.hidden = true; welcomeDashboard.style.setProperty('display','none','important');
      const economyDashboard = document.getElementById('economy-dashboard');
      const levelsDashboard = document.getElementById('levels-dashboard');
      const economyEditorNode = document.getElementById('economy-editor');
      const activeEconomyForm = economyEditorNode && economyEditorNode.querySelector('form');
      const otherModulePanel = document.getElementById('other-module-construction');
      const moduleStatus = document.querySelector('.server-module-panel .module-status');
      const suggestionsDashboard = document.getElementById('suggestions-dashboard');
      const moderationDashboard = document.getElementById('moderation-dashboard');
      suggestionsDashboard.hidden = true; suggestionsDashboard.style.setProperty('display','none','important');
      moderationDashboard.hidden = true; moderationDashboard.style.setProperty('display','none','important');

      // Primero se selecciona una única vista. Cada módulo abre su propio editor.
      if (isWelcome) {
        giveawaysDashboard.hidden = true; giveawaysDashboard.style.setProperty('display','none','important');
        economyDashboard.hidden = true; economyDashboard.style.setProperty('display','none','important');
        levelsDashboard.hidden = true; levelsDashboard.style.setProperty('display','none','important');
        reactionRolesDashboard.hidden = true; reactionRolesDashboard.style.setProperty('display','none','important');
        otherModulePanel.hidden = true; otherModulePanel.style.setProperty('display','none','important');
        welcomeDashboard.hidden = false; welcomeDashboard.removeAttribute('hidden'); welcomeDashboard.style.setProperty('display','grid','important');
        if (moduleStatus) moduleStatus.textContent='CONFIGURACIÓN';
        welcomeLoad(); welcomeShowSection(welcomeCurrentSection,false);
      } else if (isGiveaways) {
        economyDashboard.hidden = true; economyDashboard.style.setProperty('display','none','important');
        levelsDashboard.hidden = true; levelsDashboard.style.setProperty('display','none','important');
        reactionRolesDashboard.hidden = true; reactionRolesDashboard.style.setProperty('display','none','important');
        otherModulePanel.hidden = true; otherModulePanel.style.setProperty('display','none','important');
        giveawaysDashboard.hidden = false; giveawaysDashboard.removeAttribute('hidden'); giveawaysDashboard.style.setProperty('display','grid','important');
        if (moduleStatus) moduleStatus.textContent='CONFIGURACIÓN';
        giveawayLoad(); giveawayShowSection('create');
      } else if (isReactionRoles) {
        giveawaysDashboard.hidden = true; giveawaysDashboard.style.setProperty('display','none','important');
        economyDashboard.hidden = true; economyDashboard.style.setProperty('display','none','important');
        levelsDashboard.hidden = true; levelsDashboard.style.setProperty('display','none','important');
        otherModulePanel.hidden = true; otherModulePanel.style.setProperty('display','none','important');
        reactionRolesDashboard.hidden = false; reactionRolesDashboard.removeAttribute('hidden'); reactionRolesDashboard.style.setProperty('display','grid','important');
        if (moduleStatus) moduleStatus.textContent='CONFIGURACIÓN';
      } else if (isLevels) {
        giveawaysDashboard.hidden = true; giveawaysDashboard.style.setProperty('display','none','important');
        reactionRolesDashboard.hidden = true; reactionRolesDashboard.style.setProperty('display','none','important');
        economyDashboard.hidden = true;
        economyDashboard.style.setProperty('display', 'none', 'important');
        otherModulePanel.hidden = true;
        otherModulePanel.style.setProperty('display', 'none', 'important');
        levelsDashboard.hidden = false;
        levelsDashboard.removeAttribute('hidden');
        levelsDashboard.style.setProperty('display', 'grid', 'important');
        if (moduleStatus) moduleStatus.textContent = 'CONFIGURACIÓN';
      } else if (isEconomy) {
        giveawaysDashboard.hidden = true; giveawaysDashboard.style.setProperty('display','none','important');
        reactionRolesDashboard.hidden = true; reactionRolesDashboard.style.setProperty('display','none','important');
        levelsDashboard.hidden = true;
        levelsDashboard.style.setProperty('display', 'none', 'important');
        otherModulePanel.hidden = true;
        otherModulePanel.style.setProperty('display', 'none', 'important');
        economyDashboard.hidden = false;
        economyDashboard.style.setProperty('display', 'grid', 'important');
        if (moduleStatus) moduleStatus.textContent = 'CONFIGURACIÓN';
      } else if (isSuggestions) {
        giveawaysDashboard.hidden = true; giveawaysDashboard.style.setProperty('display','none','important');
        reactionRolesDashboard.hidden = true; reactionRolesDashboard.style.setProperty('display','none','important');
        welcomeDashboard.hidden = true; welcomeDashboard.style.setProperty('display','none','important');
        economyDashboard.hidden = true; economyDashboard.style.setProperty('display','none','important');
        levelsDashboard.hidden = true; levelsDashboard.style.setProperty('display','none','important');
        moderationDashboard.hidden = true; moderationDashboard.style.setProperty('display','none','important');
        otherModulePanel.hidden = true; otherModulePanel.style.setProperty('display','none','important');
        suggestionsDashboard.hidden = false; suggestionsDashboard.removeAttribute('hidden'); suggestionsDashboard.style.setProperty('display','grid','important');
        if (moduleStatus) moduleStatus.textContent = 'CONFIGURACIÓN';
        suggestionsLoad(); suggestionsShowSection('settings');
      } else if (isModeration) {
        giveawaysDashboard.hidden = true; giveawaysDashboard.style.setProperty('display','none','important');
        reactionRolesDashboard.hidden = true; reactionRolesDashboard.style.setProperty('display','none','important');
        welcomeDashboard.hidden = true; welcomeDashboard.style.setProperty('display','none','important');
        economyDashboard.hidden = true; economyDashboard.style.setProperty('display','none','important');
        levelsDashboard.hidden = true; levelsDashboard.style.setProperty('display','none','important');
        suggestionsDashboard.hidden = true; suggestionsDashboard.style.setProperty('display','none','important');
        otherModulePanel.hidden = true; otherModulePanel.style.setProperty('display','none','important');
        moderationDashboard.hidden = false; moderationDashboard.removeAttribute('hidden'); moderationDashboard.style.setProperty('display','grid','important');
        if (moduleStatus) moduleStatus.textContent = 'CONFIGURACIÓN';
        moderationRender(moderationCurrent || 'antispam');
      } else {
        giveawaysDashboard.hidden = true; giveawaysDashboard.style.setProperty('display','none','important');
        reactionRolesDashboard.hidden = true; reactionRolesDashboard.style.setProperty('display','none','important');
        economyDashboard.hidden = true;
        economyDashboard.style.setProperty('display', 'none', 'important');
        levelsDashboard.hidden = true;
        levelsDashboard.style.setProperty('display', 'none', 'important');
        otherModulePanel.hidden = false;
        otherModulePanel.style.setProperty('display', 'block', 'important');
        if (moduleStatus) moduleStatus.textContent = 'PRÓXIMAMENTE';
      }

      // Asegura que Reaction Roles solo aparezca al seleccionar su módulo.
      // Evita que quede una segunda vista visible debajo de cualquier otro módulo.
      if (!isReactionRoles) {
        reactionRolesDashboard.hidden = true;
        reactionRolesDashboard.style.setProperty('display', 'none', 'important');
      }

      // Guarda el borrador anterior de forma segura, sin interrumpir la navegación.
      if (!isEconomy && !economyDashboard.hidden) {
        try {
          if (activeEconomyForm) {
            economyData[economyCurrentKey] = {
              ...(economyData[economyCurrentKey] || {}),
              ...economyReadForm(activeEconomyForm)
            };
            saveEconomyDraft();
          }
        } catch (error) {
          console.warn('No se pudo guardar el borrador de Economía al cambiar de módulo:', error);
        }
        if (economyEditorNode) economyEditorNode.replaceChildren();
      }
      if (!isLevels && !levelsDashboard.hidden) {
        try {
          const levelsForm = levelsEditor && levelsEditor.querySelector('form');
          if (levelsForm) {
            levelsData[levelsCurrentKey] = { ...(levelsData[levelsCurrentKey] || {}), ...economyReadForm(levelsForm) };
            saveLevelsDraft();
          }
        } catch (error) {
          console.warn('No se pudo guardar el borrador de Niveles al cambiar de módulo:', error);
        }
        if (levelsEditor) levelsEditor.replaceChildren();
      }
      if (isEconomy) renderEconomySection(economyCurrentKey);
      if (isLevels) renderLevelsSection(levelsCurrentKey);
      studioEnhanceResourceFields(adminView);
    });
  });
    document.getElementById('back-servers').addEventListener('click', () => showSection('servers'));
  // Refrescar al volver a la pestaña y periódicamente mientras se consulta Servidores.
  window.addEventListener('focus', () => {
    if (!serversContent.hidden) loadServers();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !serversContent.hidden) loadServers();
  });
  setInterval(() => {
    if (!document.hidden && !serversContent.hidden) loadServers();
  }, 15000);


  try {
    const response = await fetch('/api/me', { credentials: 'same-origin' });
    if (!response.ok) {
      if (response.status === 403) {
        const result = await response.json().catch(() => ({}));
        if (result.reason === 'account_too_new') {
          const ageGate = document.getElementById('discord-age-gate');
          const ageMessage = document.getElementById('discord-age-message');
          const security = document.getElementById('security-gate');
          const days = Math.max(1, Number(result.daysRemaining) || 1);
          if (ageMessage) ageMessage.textContent = 'Tu cuenta de Discord aún no cumple los 3 días. Vuelve a intentarlo dentro de ' + days + (days === 1 ? ' día.' : ' días.');
          if (ageGate) { ageGate.hidden = false; ageGate.style.setProperty('display', 'grid', 'important'); ageGate.style.setProperty('z-index', '2147483647', 'important'); }
          if (security) { security.hidden = true; security.style.setProperty('display', 'none', 'important'); }
        }
      }
      return;
    }
    const data = await response.json();
    if (!data.authenticated || !data.user) return;

    const user = data.user;
    const founderUserId = '1574644219820253266';

    // El Founder puede permanecer fuera del dashboard sin el cierre automático de 30 minutos.
    const awayKey = 'blex-dashboard-away-since';
    const hasAwayExemption = String(user.id) === founderUserId;
    let sessionExpiredByAway = false;
    let sessionLogoutStarted = false;

    if (hasAwayExemption) {
      try { sessionStorage.removeItem(awayKey); } catch (_) {}
    } else {
      try {
        const awaySince = Number(sessionStorage.getItem(awayKey) || 0);
        if (awaySince && Date.now() - awaySince > 30 * 60 * 1000) sessionExpiredByAway = true;
        sessionStorage.removeItem(awayKey);
      } catch (_) {}

      async function closeSessionAfterAway() {
        if (sessionLogoutStarted) return;
        sessionLogoutStarted = true;
        sessionExpiredByAway = true;
        try { sessionStorage.removeItem(awayKey); } catch (_) {}
        try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); }
        finally { window.location.replace('/'); }
      }

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          try { sessionStorage.setItem(awayKey, String(Date.now())); } catch (_) {}
          return;
        }
        let awaySince = 0;
        try { awaySince = Number(sessionStorage.getItem(awayKey) || 0); } catch (_) {}
        if (awaySince && Date.now() - awaySince > 30 * 60 * 1000) closeSessionAfterAway();
        else { try { sessionStorage.removeItem(awayKey); } catch (_) {} }
      });

      window.addEventListener('pagehide', () => {
        try { sessionStorage.setItem(awayKey, String(Date.now())); } catch (_) {}
      });

      if (sessionExpiredByAway) {
        await closeSessionAfterAway();
        return;
      }
    }

    window.__blexDiscordUserId = user.id;
    window.__blexDiscordUsername = user.global_name || user.username || 'Usuario';
    window.__blexDiscordAvatar = user.avatar
      ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.png?size=128`
      : 'https://cdn.discordapp.com/embed/avatars/0.png';
    window.dispatchEvent(new CustomEvent('blex-user-ready', { detail: { id: user.id } }));
    avatar.src = user.avatar
      ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.png?size=128`
      : 'https://cdn.discordapp.com/embed/avatars/0.png';
    accountName.textContent = user.username || 'Cuenta de Discord';
    const hasNitro = [1, 2].includes(Number(user.premium_type || 0));
    document.documentElement.classList.toggle('nitro-member', hasNitro);
    const existingNitroBadge = document.getElementById('account-nitro-badge');
    if (existingNitroBadge) existingNitroBadge.remove();
    if (hasNitro) {
      const nitroBadge = document.createElement('span');
      nitroBadge.id = 'account-nitro-badge';
      nitroBadge.className = 'nitro-member-badge';
      nitroBadge.textContent = 'NITRO';
      nitroBadge.title = 'Discord Nitro detectado';
      accountName.appendChild(nitroBadge);
    }
    welcome.hidden = true;
    if (publicFeatures) publicFeatures.hidden = true;
    accountView.hidden = false;

    avatarButton.addEventListener('click', () => {
      accountMenu.hidden = !accountMenu.hidden;
    });
    logoutButton.addEventListener('click', async () => {
      logoutButton.disabled = true;
      try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); }
      finally { window.location.replace('/'); }
    });
    document.addEventListener('click', (event) => {
      if (!accountMenu.contains(event.target) && !avatarButton.contains(event.target)) {
        accountMenu.hidden = true;
      }
    });
  } catch (error) {
    console.error('No se pudo comprobar la sesión de Discord:', error);
  }
})();


// Block Blast: efectos, progresión, pantalla final y sonidos generados.
(() => {
  const boardEl=document.getElementById('blast-board');
  if(!boardEl)return;
  const scoreEl=document.getElementById('blast-score'),bestEl=document.getElementById('blast-best');
  const piecesEl=document.getElementById('blast-pieces'),hintEl=document.getElementById('blast-hint');
  const resetEl=document.getElementById('blast-reset'),soundBtn=document.getElementById('blast-sound');
  const overlay=document.getElementById('blast-gameover'),finalScore=document.getElementById('blast-final-score');
  const leaderboardEl=document.getElementById('blast-leaderboard');
  const leaderboardKey='blex-blockblast-top10-v1';
  const SIZE=8,COLORS=['#20c7ff','#a855f7','#ff4d8d','#ffad32','#35d68a','#5578ff','#f05bd5'];
  const SHAPES=[[[0,0]],[[0,0],[0,1]],[[0,0],[0,1],[0,2]],[[0,0],[1,0],[2,0]],[[0,0],[0,1],[1,0],[1,1]],[[0,0],[0,1],[0,2],[1,0]],[[0,0],[1,0],[1,1],[2,1]],[[0,1],[1,0],[1,1],[1,2]],[[0,0],[1,0],[2,0],[2,1]],[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]],[[0,0],[0,1],[0,2],[1,1]],[[0,0],[1,0],[2,0],[3,0]],[[0,0],[0,1],[0,2],[0,3]],[[0,0],[1,0],[2,0],[3,0],[4,0]],[[0,0],[0,1],[1,0],[1,1],[2,0],[2,1]]];
  let grid,score,pieces,best=0,storageKey='blex-blockblast-best-guest',drag=null,gameOver=false,combo=0,level=1,soundOn=true,audioCtx=null;
  function tone(freq=440,duration=.09,type='sine',volume=.045){
    if(!soundOn)return;
    try{audioCtx=audioCtx||new(window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==='suspended')audioCtx.resume();
      const osc=audioCtx.createOscillator(),gain=audioCtx.createGain();osc.type=type;osc.frequency.setValueAtTime(freq,audioCtx.currentTime);
      gain.gain.setValueAtTime(volume,audioCtx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+duration);
      osc.connect(gain);gain.connect(audioCtx.destination);osc.start();osc.stop(audioCtx.currentTime+duration);
    }catch(_){}
  }
  function sound(kind){
    if(kind==='place')tone(390,.07,'triangle');
    if(kind==='clear'){tone(540,.12,'sine');setTimeout(()=>tone(760,.16,'sine'),75);}
    if(kind==='combo'){[520,660,820].forEach((n,i)=>setTimeout(()=>tone(n,.19,'triangle'),i*85));}
    if(kind==='level'){[440,554,659,880].forEach((n,i)=>setTimeout(()=>tone(n,.22,'sine'),i*95));}
    if(kind==='record'){[660,880,1100].forEach((n,i)=>setTimeout(()=>tone(n,.2,'triangle'),i*100));}
    if(kind==='lose'){tone(330,.2,'sawtooth',.025);setTimeout(()=>tone(220,.35,'sawtooth',.025),180);}
  }
  if(soundBtn)soundBtn.addEventListener('click',()=>{soundOn=!soundOn;soundBtn.textContent=soundOn?'♫ Sonido: activado':'♪ Sonido: desactivado';if(soundOn)tone(660,.1);});

  // Canciones destacadas y buscador de YouTube sin API key.
  const musicFrame=document.getElementById('blast-music-frame');
  const musicTitle=document.getElementById('blast-music-title');
  const playlistEl=document.getElementById('blast-playlist');
  const searchForm=document.getElementById('blast-music-search');
  const searchInput=document.getElementById('blast-music-query');
  const searchStatus=document.getElementById('blast-music-status');
  const searchResults=document.getElementById('blast-search-results');
  const tracks=[
    {title:'Una Noche en Medellín',artist:'Cris MJ',id:'tgB5Iw6rVvM'},
    {title:'M.A.I',artist:'Milo J',id:'MldGX_mbS-o'},
    {title:'Rara Vez',artist:'Milo J',id:'sxPcobu7qbo'}
  ];
  function playYouTube(video){
    if(!video||!video.id||!musicFrame)return;
    musicFrame.src='https://www.youtube-nocookie.com/embed/'+encodeURIComponent(video.id)+'?autoplay=1&rel=0';
    musicTitle.textContent=(video.title||'Video de YouTube')+(video.artist?' · '+video.artist:'');
    document.querySelectorAll('.blast-track,.blast-search-result').forEach(button=>button.classList.toggle('is-playing',button.dataset.videoId===video.id));
  }
  function addMusicResult(video,container,featured){
    const button=document.createElement('button');button.type='button';button.className=featured?'blast-track':'blast-search-result';button.dataset.videoId=video.id;
    const title=document.createElement('strong');title.textContent=video.title||'Video de YouTube';
    const artist=document.createElement('span');artist.textContent=video.artist||video.channel||'YouTube';
    button.append(title,artist);button.addEventListener('click',()=>playYouTube(video));container.appendChild(button);
  }
  if(playlistEl)tracks.forEach(track=>addMusicResult(track,playlistEl,true));
  if(searchForm)searchForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const query=(searchInput.value||'').trim();
    if(query.length<2){searchStatus.textContent='Escribe al menos 2 caracteres.';return;}
    const submit=searchForm.querySelector('button[type="submit"]');
    submit.disabled=true;searchStatus.textContent='Buscando canciones…';searchResults.replaceChildren();
    try{
      const response=await fetch('/api/youtube-search?q='+encodeURIComponent(query));
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||'No se pudo buscar en YouTube.');
      if(!data.items.length){searchStatus.textContent='No encontramos resultados. Prueba con otro nombre.';return;}
      data.items.forEach(video=>addMusicResult(video,searchResults,false));
      searchStatus.textContent='Resultados encontrados: '+data.items.length+'. Pulsa una canción para reproducirla aquí.';
    }catch(error){searchStatus.textContent=error.message||'No se pudo completar la búsqueda.';}
    finally{submit.disabled=false;}
  });

  function readBest(){try{best=Number(localStorage.getItem(storageKey))||0;}catch(_){best=0;}bestEl.textContent=best.toLocaleString('es-CO');}
  function readLeaderboard(){
    try{
      const raw=JSON.parse(localStorage.getItem(leaderboardKey)||'[]');
      if(!Array.isArray(raw))return[];
      const byPlayer=new Map();
      raw.filter(x=>x&&Number.isFinite(Number(x.score))).forEach(entry=>{
        const name=String(entry.name||'').trim().toLocaleLowerCase('es');
        const id=String(entry.playerId||'');
        // Discord username identifica la misma cuenta aunque una partida se guardara como invitado.
        const key=name?'name:'+name:'id:'+id;
        const current=byPlayer.get(key);
        if(current){
          current.score=Math.max(Number(current.score)||0,Number(entry.score)||0);
          current.at=Math.max(Number(current.at)||0,Number(entry.at)||0);
          if(id&&id!=='guest')current.playerId=id;
          if(entry.name)current.name=entry.name;
        }else{
          byPlayer.set(key,{...entry,playerId:id||'guest',score:Number(entry.score)||0});
        }
      });
      return [...byPlayer.values()].sort((a,b)=>b.score-a.score||a.at-b.at);
    }catch(_){return[];}
  }
  function renderLeaderboard(){
    if(!leaderboardEl)return;
    const list=readLeaderboard();leaderboardEl.replaceChildren();
    if(!list.length){const empty=document.createElement('p');empty.className='blast-leader-empty';empty.textContent='Todavía no hay puntuaciones. ¡Sé el primero en entrar!';leaderboardEl.appendChild(empty);return;}
    list.forEach((entry,index)=>{const row=document.createElement('div');row.className='blast-rank-row'+(index===0?' is-first':'');
      const rank=document.createElement('span');rank.className='blast-rank-position';rank.textContent=String(index+1).padStart(2,'0');
      const name=document.createElement('strong');name.className='blast-rank-name';name.textContent=entry.name||'Jugador';
      const points=document.createElement('b');points.className='blast-rank-score';points.textContent=Number(entry.score).toLocaleString('es-CO')+' pts';
      row.append(rank,name,points);leaderboardEl.appendChild(row);
    });
  }
  function saveLeaderboard(){
    const playerId=window.__blexDiscordUserId||'guest';
    const name=(document.getElementById('account-name')?.textContent||'Jugador').trim().slice(0,32);
    const record=best; // Guardar siempre el récord personal, nunca la última partida.
    const list=readLeaderboard();
    const normalizedName=(name||'Jugador').toLocaleLowerCase('es');
    const matches=list.filter(entry=>entry.playerId===playerId||String(entry.name||'').trim().toLocaleLowerCase('es')===normalizedName);
    const previous=matches.shift();
    if(previous){
      previous.playerId=playerId;
      previous.name=name||previous.name||'Jugador';
      previous.score=Math.max(Number(previous.score)||0,record,...matches.map(entry=>Number(entry.score)||0));
      previous.at=Date.now();
      matches.forEach(entry=>{const index=list.indexOf(entry);if(index>=0)list.splice(index,1);});
    }else{
      list.push({playerId,name:name||'Jugador',score:record,at:Date.now()});
    }
    list.sort((a,b)=>Number(b.score)-Number(a.score)||Number(a.at)-Number(b.at));
    const top=list.slice(0,10);try{localStorage.setItem(leaderboardKey,JSON.stringify(top));}catch(_){}
    renderLeaderboard();
  }
  function setPlayer(id){
    storageKey='blex-blockblast-best-'+(id||'guest');
    readBest();
    if(id){
      const name=(document.getElementById('account-name')?.textContent||'Jugador').trim().slice(0,32);
      const list=readLeaderboard();
      const guestRows=list.filter(entry=>entry.playerId==='guest'&&String(entry.name||'').toLowerCase()===name.toLowerCase());
      const own=list.find(entry=>entry.playerId===String(id));
      guestRows.forEach(entry=>{
        if(own)own.score=Math.max(Number(own.score)||0,Number(entry.score)||0);
        else{list.push({...entry,playerId:String(id),name});}
        const index=list.indexOf(entry);if(index>=0)list.splice(index,1);
      });
      const deduped=new Map();
      list.forEach(entry=>{
        const key=String(entry.playerId||'');
        const prev=deduped.get(key);
        if(prev)prev.score=Math.max(Number(prev.score)||0,Number(entry.score)||0);
        else deduped.set(key,entry);
      });
      const clean=[...deduped.values()].sort((a,b)=>Number(b.score)-Number(a.score)||Number(a.at)-Number(b.at)).slice(0,10);
      try{localStorage.setItem(leaderboardKey,JSON.stringify(clean));}catch(_){}
    }
    renderLeaderboard();
  }
  function updateScore(value){
    score=value;scoreEl.textContent=score.toLocaleString('es-CO');
    const nextLevel=Math.floor(score/100)+1;
    if(nextLevel>level){level=nextLevel;applyLevelTheme();boardEl.classList.remove('level-flash');void boardEl.offsetWidth;boardEl.classList.add('level-flash');hintEl.textContent='¡NIVEL '+level+'! ¡Nuevo color desbloqueado!';sound('level');}
    if(score>best){best=score;bestEl.textContent=best.toLocaleString('es-CO');try{localStorage.setItem(storageKey,String(best));}catch(_){}}
  }
  const levelPalettes=[
    ['#25104b','#6d28d9','#c084fc'],['#082f49','#0891b2','#67e8f9'],['#3b1028','#be185d','#f9a8d4'],
    ['#352006','#b45309','#fcd34d'],['#082d22','#059669','#6ee7b7'],['#172554','#2563eb','#93c5fd'],
    ['#3b1020','#e11d48','#fda4af'],['#292044','#7c3aed','#ddd6fe'],['#26320a','#65a30d','#bef264'],
    ['#3a1708','#c2410c','#fdba74'],['#102a43','#0f766e','#5eead4'],['#32104b','#a21caf','#f0abfc']
  ];
  let activePalette=0;
  function applyLevelTheme(){
    // Paletas aleatorias, pero el nivel 1000 siempre es negro.
    activePalette=level>=1000?-1:Math.floor(Math.random()*levelPalettes.length);
    const card=document.querySelector('.blast-card');
    const palette=activePalette<0?['#000000','#050505','#242424']:levelPalettes[activePalette];
    const root=document.getElementById('minigame-content');
    root.style.setProperty('--blast-level-a',palette[0]);
    root.style.setProperty('--blast-level-b',palette[1]);
    root.style.setProperty('--blast-level-glow',palette[2]);
    root.dataset.level=String(level);
    root.classList.toggle('blast-max-level',level>=1000);
    if(card)card.dataset.level=String(level);
  }
  function randomPiece(){return{cells:SHAPES[Math.floor(Math.random()*SHAPES.length)],color:COLORS[Math.floor(Math.random()*COLORS.length)]};}
  function fits(piece,row,col){return piece.cells.every(([r,c])=>row+r>=0&&col+c>=0&&row+r<SIZE&&col+c<SIZE&&!grid[row+r][col+c]);}
  function hasAnyMove(){return pieces.some(piece=>piece&&grid.some((line,r)=>line.some((_,c)=>fits(piece,r,c))));}
  function boardPosition(x,y){const rect=boardEl.getBoundingClientRect(),style=getComputedStyle(boardEl),gap=parseFloat(style.gap)||0,pad=parseFloat(style.paddingLeft)||0,inner=rect.width-pad*2,cell=(inner-gap*(SIZE-1))/SIZE,px=x-rect.left-pad,py=y-rect.top-pad;if(px<0||py<0||px>inner||py>inner)return null;const col=Math.floor(px/(cell+gap)),row=Math.floor(py/(cell+gap));return row<SIZE&&col<SIZE?{row,col}:null;}
  function clearPreview(){boardEl.querySelectorAll('.blast-cell').forEach(c=>c.classList.remove('preview-valid','preview-invalid'));}
  function updatePreview(pos){clearPreview();if(!drag||!pos)return;const valid=fits(drag.piece,pos.row,pos.col);drag.piece.cells.forEach(([r,c])=>{const y=pos.row+r,x=pos.col+c;if(y<0||x<0||y>=SIZE||x>=SIZE)return;const cell=boardEl.children[y*SIZE+x];cell.classList.add(valid?'preview-valid':'preview-invalid');cell.style.setProperty('--preview-color',drag.piece.color);});drag.position=valid?pos:null;}
  function draw(){
    boardEl.replaceChildren();
    grid.forEach((line,r)=>line.forEach((value,c)=>{const cell=document.createElement('div');cell.className='blast-cell'+(value?' filled':'');if(value)cell.style.setProperty('--block-color',value);cell.setAttribute('aria-label','Fila '+(r+1)+', columna '+(c+1));boardEl.appendChild(cell);}));
    piecesEl.replaceChildren();
    pieces.forEach((piece,index)=>{const slot=document.createElement('div');slot.className='blast-piece'+(!piece?' used':'');if(piece){const mr=Math.max(...piece.cells.map(p=>p[0]))+1,mc=Math.max(...piece.cells.map(p=>p[1]))+1;slot.style.setProperty('--piece-rows',mr);slot.style.setProperty('--piece-cols',mc);piece.cells.forEach(([r,c])=>{const b=document.createElement('i');b.style.gridRow=String(r+1);b.style.gridColumn=String(c+1);b.style.setProperty('--block-color',piece.color);slot.appendChild(b);});slot.addEventListener('pointerdown',e=>{if(drag||gameOver)return;e.preventDefault();const rect=slot.getBoundingClientRect();drag={index,piece,pointerId:e.pointerId};slot.classList.add('dragging');try{slot.setPointerCapture(e.pointerId);}catch(_){}hintEl.textContent='Suelta la ficha en una zona libre del tablero.';updatePreview(boardPosition(e.clientX,e.clientY));});}piecesEl.appendChild(slot);});
  }
  function endGame(){gameOver=true;piecesEl.classList.add('game-over');finalScore.textContent=score.toLocaleString('es-CO');saveLeaderboard();overlay.hidden=false;hintEl.textContent='¡Buen intento! No quedan movimientos.';sound('lose');}
  function place(row,col){
    const piece=pieces[drag.index];if(!piece||!fits(piece,row,col))return false;
    piece.cells.forEach(([r,c])=>grid[row+r][col+c]=piece.color);
    const rows=grid.map((line,i)=>line.every(Boolean)?i:-1).filter(i=>i>=0),cols=Array.from({length:SIZE},(_,c)=>grid.every(line=>line[c])?c:-1).filter(c=>c>=0);
    const cleared=rows.length+cols.length;
    rows.forEach(r=>grid[r].fill(0));cols.forEach(c=>grid.forEach(line=>line[c]=0));
    pieces[drag.index]=null;drag=null;
    if(cleared){combo++;boardEl.classList.remove('clear-flash');void boardEl.offsetWidth;boardEl.classList.add('clear-flash');sound(combo>1?'combo':'clear');}
    else{combo=0;sound('place');}
    const oldBest=best;updateScore(score+piece.cells.length+cleared*10+Math.max(0,combo-1)*5);
    if(score>oldBest&&score===best&&score>0){hintEl.textContent='¡NUEVO RÉCORD!';sound('record');}
    else if(cleared>1){hintEl.textContent='¡Increíble! '+cleared+' líneas · ¡COMBO x'+combo+'!';}
    else if(cleared===1){hintEl.textContent='¡Excelente! Línea completada.';}
    else if(level>1){hintEl.textContent='¡Bien hecho! Nivel '+level+' alcanzado.';}
    else hintEl.textContent='¡Bien hecho! Ficha colocada.';
    if(pieces.every(p=>!p))pieces=[randomPiece(),randomPiece(),randomPiece()];
    draw();
    if(!hasAnyMove())endGame();
    return true;
  }
  document.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.pointerId)return;updatePreview(boardPosition(e.clientX,e.clientY));},{passive:true});
  function finishDrag(e){if(!drag||e.pointerId!==drag.pointerId)return;const target=drag.position;clearPreview();if(target)place(target.row,target.col);else{drag=null;draw();hintEl.textContent='No se colocó. Prueba otra zona del tablero.';}}
  document.addEventListener('pointerup',finishDrag);
  document.addEventListener('pointercancel',e=>{if(!drag||e.pointerId!==drag.pointerId)return;drag=null;clearPreview();draw();});
  function newGame(){grid=Array.from({length:SIZE},()=>Array(SIZE).fill(0));pieces=[randomPiece(),randomPiece(),randomPiece()];drag=null;gameOver=false;combo=0;level=1;overlay.hidden=true;piecesEl.classList.remove('game-over');boardEl.classList.remove('clear-flash','level-flash');applyLevelTheme();updateScore(0);hintEl.textContent='Arrastra las fichas al tablero. ¡Completa líneas y consigue combos!';draw();}
  resetEl.addEventListener('click',newGame);
  const again=document.getElementById('blast-play-again');if(again)again.addEventListener('click',newGame);
  readBest();renderLeaderboard();newGame();window.addEventListener('blex-user-ready',e=>setPlayer(e.detail&&e.detail.id));
  const check=setInterval(()=>{if(window.__blexDiscordUserId){setPlayer(window.__blexDiscordUserId);clearInterval(check);}},400);setTimeout(()=>clearInterval(check),10000);
})();


// Indicadores en vivo junto al perfil: FPS del navegador y latencia de red.
(() => {
  const fpsNode = document.getElementById('device-fps');
  const pingNode = document.getElementById('device-ping');
  if (!fpsNode || !pingNode) return;
  let frames = 0;
  let start = 0;
  function measureFrame(now) {
    if (!start) start = now;
    frames++;
    if (now - start >= 1000) {
      const fps = Math.round(frames * 1000 / (now - start));
      fpsNode.textContent = fps + ' FPS';
      fpsNode.parentElement.title = 'Fotogramas por segundo medidos en el navegador';
      frames = 0;
      start = now;
    }
    requestAnimationFrame(measureFrame);
  }
  requestAnimationFrame(measureFrame);
  async function measureConnection() {
    if (!navigator.onLine) {
      pingNode.textContent = 'Sin red';
      pingNode.parentElement.title = 'El navegador informa que no hay conexión';
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const began = performance.now();
    try {
      const response = await fetch('/api/staff?ping=' + Date.now(), {
        method: 'GET', cache: 'no-store', credentials: 'same-origin', signal: controller.signal
      });
      if (!response.ok && response.status >= 500) throw new Error('Servidor no disponible');
      const ms = Math.round(performance.now() - began);
      pingNode.textContent = ms + ' ms';
      pingNode.parentElement.title = 'Latencia medida hasta My Support';
    } catch (_) {
      pingNode.textContent = 'Sin medir';
      pingNode.parentElement.title = 'No se pudo medir la latencia hasta My Support';
    } finally {
      clearTimeout(timeout);
    }
  }
  measureConnection();
  setInterval(measureConnection, 15000);
  window.addEventListener('online', measureConnection);
  window.addEventListener('offline', () => { pingNode.textContent = 'Sin red'; });
})();
