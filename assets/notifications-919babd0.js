/* Daily Bible Study notification controls.
   Records opt-in only after browser permission, Firebase registration and the
   Firestore write all succeed. Public functions are always defined so the
   reader menu and Privacy page work in every state. */
(function () {
  'use strict';

  var firebaseConfig = {
    apiKey: 'AIzaSyCkxvPgrgtVOVFhE3iprkZsM9iQT_xf-do',
    authDomain: 'blessed-content-bible-study.firebaseapp.com',
    projectId: 'blessed-content-bible-study',
    storageBucket: 'blessed-content-bible-study.firebasestorage.app',
    messagingSenderId: '707607010200',
    appId: '1:707607010200:web:7f15b6b0fd3d662ab469ed',
    measurementId: 'G-BY2BM5HTX4'
  };
  var vapidKey = 'BNBrwPnK6OvDZ-QdVztthcprC77oHv2NY3tD1NKa2Fu4ls1yWbtQ_SC9DL1WhMkj0DC_YfFzHAgRJiidhiN96HI';
  var supported = 'Notification' in window &&
    'serviceWorker' in navigator && 'PushManager' in window;
  var bannerMode = 'invite';
  var confirmationTimer = null;

  function isHalfHourTime(value) {
    return /^(?:[01]\d|2[0-3]):(?:00|30)$/.test(value || '');
  }

  function notificationSchedule() {
    var time = '07:30';
    try { time = localStorage.getItem('dbs_notif_time') || time; } catch (error) {}
    if (!isHalfHourTime(time)) time = '07:30';
    var timeZone = 'America/Chicago';
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || timeZone; } catch (error) {}
    return { notificationTime: time, timeZone: timeZone };
  }

  function getCookie(name) {
    var match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : null;
  }
  function setCookie(name, value) {
    document.cookie = name + '=' + encodeURIComponent(value) +
      ';path=/bible-study/;max-age=31536000;SameSite=Lax;Secure';
  }
  function notifyChange() {
    window.dispatchEvent(new Event('dbs-notification-change'));
  }
  function banner() { return document.getElementById('notifBanner'); }
  function bannerText() {
    var node = banner();
    return node ? node.querySelector('.notif-banner-text') : null;
  }
  function bannerButtons() {
    var node = banner();
    return node ? {
      yes: node.querySelector('.notif-btn-yes'),
      no: node.querySelector('.notif-btn-no')
    } : { yes: null, no: null };
  }
  function writeBannerMessage(message, linkLabel) {
    var text = bannerText();
    if (!text) return;
    text.textContent = message;
    text.setAttribute('role', 'status');
    text.setAttribute('aria-live', 'polite');
    if (linkLabel) {
      text.appendChild(document.createTextNode(' '));
      var link = document.createElement('a');
      link.href = '/bible-study/privacy.html#notifications';
      link.textContent = linkLabel;
      text.appendChild(link);
    }
  }
  function setBannerState(mode, error) {
    bannerMode = mode;
    var node = banner();
    var buttons = bannerButtons();
    if (!node) return;
    if (confirmationTimer) {
      window.clearTimeout(confirmationTimer);
      confirmationTimer = null;
    }
    node.removeAttribute('aria-busy');
    if (buttons.yes) {
      buttons.yes.hidden = false;
      buttons.yes.disabled = false;
      buttons.yes.textContent = mode === 'failure' ? 'Try again' : 'Yes, notify me';
    }
    if (buttons.no) {
      buttons.no.hidden = false;
      buttons.no.disabled = false;
      buttons.no.textContent = mode === 'invite' ? 'No thanks' : 'Close';
    }
    if (mode === 'pending') {
      writeBannerMessage('Turning on daily reminders…');
      node.setAttribute('aria-busy', 'true');
      if (buttons.yes) buttons.yes.disabled = true;
      if (buttons.no) buttons.no.disabled = true;
      return;
    }
    if (mode === 'success') {
      writeBannerMessage(
        'Daily reminders are on for this browser.',
        'Change the reminder time in reader controls.'
      );
      if (buttons.yes) buttons.yes.hidden = true;
      if (buttons.no) buttons.no.hidden = true;
      confirmationTimer = window.setTimeout(hideBanner, 10000);
      return;
    }
    if (mode === 'failure') {
      var detail = error && (error.message || String(error));
      var blocked = !supported || Notification.permission === 'denied' ||
        /permission was not granted/i.test(detail || '');
      writeBannerMessage(
        !supported ? 'This browser does not support website notifications.' :
          (blocked ? 'Notifications are blocked or were not allowed in this browser.' :
          (/push service error/i.test(detail || '') ?
            'Your browser did not finish connecting to its messaging service. Turn on push messaging in your browser settings, then try again.' :
            'Notification setup did not finish. Check your connection, then try again.')),
        'Open reader controls for help.'
      );
      if (blocked && buttons.yes) buttons.yes.hidden = true;
    }
  }
  function hideBanner() {
    var node = banner();
    if (!node) return;
    node.classList.add('hidden');
    node.setAttribute('aria-hidden', 'true');
  }
  function showBanner() {
    var node = banner();
    if (!node) return;
    node.classList.remove('hidden');
    node.setAttribute('aria-hidden', 'false');
  }
  function setFailure(error) {
    setCookie('dbs_notif_registered', 'no');
    var detail = error && (error.message || String(error));
    setCookie('dbs_notif_error', /push service error/i.test(detail || '') ? 'push-service' : 'yes');
    notifyChange();
  }

  var authPromise;
  var authLibrary;
  var registrationKey = 'dbs_notif_registration';
  var actions = Promise.resolve();

  function serialize(action) {
    var pending = actions.then(action);
    actions = pending.catch(function () {});
    return pending;
  }

  function storedRegistration() {
    try { return localStorage.getItem(registrationKey); } catch (error) { return null; }
  }

  function rememberRegistration(id) {
    try {
      if (id) localStorage.setItem(registrationKey, id);
      else localStorage.removeItem(registrationKey);
    } catch (error) {}
  }

  function loadAuth() {
    if (window.firebase && typeof firebase.auth === 'function') return Promise.resolve();
    if (!authLibrary) {
      authLibrary = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js';
        script.onload = resolve;
        script.onerror = function () {
          script.remove();
          reject(new Error('Notification identity is unavailable'));
        };
        document.head.appendChild(script);
      }).catch(function (error) { authLibrary = null; throw error; });
    }
    return authLibrary;
  }

  function messagingServices() {
    if (!window.firebase) throw new Error('Firebase is unavailable');
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    return { messaging: firebase.messaging(), db: firebase.firestore() };
  }

  function notificationIdentity() {
    if (!authPromise) {
      authPromise = loadAuth().then(function () {
        var auth = firebase.auth();
        return new Promise(function (resolve, reject) {
          var unlisten = auth.onAuthStateChanged(function (user) {
            unlisten();
            if (user && user.isAnonymous) resolve(user);
            else if (user) reject(new Error('Unexpected notification identity'));
            else auth.signInAnonymously().then(function (result) { resolve(result.user); }, reject);
          }, reject);
        });
      }).catch(function (error) { authPromise = null; throw error; });
    }
    return authPromise;
  }

  async function tokenRegistration(services) {
    var worker = await navigator.serviceWorker.ready;
    var token = await services.messaging.getToken({ vapidKey: vapidKey, serviceWorkerRegistration: worker });
    if (!token || !/^[A-Za-z0-9_:-]{33,4096}$/.test(token)) {
      throw new Error('Firebase did not return a usable notification token');
    }
    var identity = await notificationIdentity();
    var bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    var id = token.substring(0, 32);
    var proof = firebase.firestore.Blob.fromUint8Array(new Uint8Array(bytes));
    return { id: id, token: token,
      owner: services.db.collection('notification_registration_owners').doc(id),
      proof: { uid: identity.uid, tokenProof: proof },
      record: services.db.collection('fcm_tokens').doc(id) };
  }

  function disableFields() {
    var fields = firebase.firestore.FieldValue;
    return { enabled: false, token: fields.delete(), userAgent: fields.delete(), updatedAt: fields.serverTimestamp() };
  }

  function hideAddress(services, id) {
    return services.db.collection('fcm_tokens').doc(id).update(disableFields());
  }

  async function register(askPermission, explicitSchedule) {
    if (!supported) throw new Error('Notifications are unsupported');
    var permission = Notification.permission;
    if (askPermission && permission === 'default') permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Notification permission was not granted');
    var services = messagingServices();
    var previous = storedRegistration();
    var registration = await tokenRegistration(services);

    // Automatic refresh adopts an existing registration without replacing its saved time or zone.
    // If Firebase has rotated the address, create a new record using the device's settings.
    var saveSchedule = askPermission || Boolean(explicitSchedule);
    if (!saveSchedule) {
      try {
        await registration.owner.set(registration.proof);
      } catch (error) {
        if (!error || error.code !== 'permission-denied') throw error;
        saveSchedule = true;
      }
    }
    if (saveSchedule) {
      var schedule = explicitSchedule || notificationSchedule();
      var batch = services.db.batch();
      batch.set(registration.owner, registration.proof);
      batch.set(registration.record, {
        token: registration.token,
        enabled: true,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        notificationTime: schedule.notificationTime,
        timeZone: schedule.timeZone
      }, { merge: true });
      await batch.commit();
    }

    rememberRegistration(registration.id);
    if (previous && previous !== registration.id) {
      try { await hideAddress(services, previous); } catch (error) {
        console.warn('Previous notification address could not be retired.');
      }
    }
    setCookie('dbs_notif', 'yes');
    setCookie('dbs_notif_registered', 'yes');
    setCookie('dbs_notif_error', 'no');
    notifyChange();
  }

  window.dbsNotifOptIn = function () {
    showBanner();
    setBannerState('pending');
    return serialize(function () { return register(true); }).then(function () {
      setBannerState('success');
      return true;
    }).catch(function (error) {
      setFailure(error);
      setBannerState('failure', error);
      console.log('Notification setup error:', error);
      return false;
    });
  };

  window.dbsNotifDismiss = function () {
    hideBanner();
    if (bannerMode === 'invite') {
      setCookie('dbs_notif', 'no');
      setCookie('dbs_notif_error', 'no');
    }
    notifyChange();
    return true;
  };


  function markDisabled() {
    rememberRegistration(null);
    setCookie('dbs_notif', 'no');
    setCookie('dbs_notif_registered', 'no');
    setCookie('dbs_notif_error', 'no');
    notifyChange();
  }

  window.dbsNotifDisable = function () {
    hideBanner();
    return serialize(async function () {
      if (!supported || (getCookie('dbs_notif_registered') !== 'yes' && !storedRegistration())) {
        markDisabled();
        return true;
      }
      try {
        var services = messagingServices();
        var previous = storedRegistration();
        if (previous) {
          await notificationIdentity();
          try { await hideAddress(services, previous); } catch (error) {
            if (!error || error.code !== 'not-found') throw error;
          }
        } else if (Notification.permission === 'granted') {
          var registration = await tokenRegistration(services);
          var batch = services.db.batch();
          batch.set(registration.owner, registration.proof);
          batch.update(registration.record, disableFields());
          try { await batch.commit(); } catch (error) {
            if (!error || error.code !== 'not-found') throw error;
          }
        } else {
          // The browser blocks legacy token access after permission is revoked.
          // Revoke the existing transport subscription without requesting permission again.
          await services.messaging.deleteToken();
          markDisabled();
          return true;
        }

        // Once the Firestore address is gone, it is safe to show reminders as off
        // even if Firebase cannot complete the secondary transport cleanup.
        markDisabled();
        try { await services.messaging.deleteToken(); } catch (error) {
          console.warn('Notification transport cleanup is pending.');
        }
        return true;
      } catch (error) {
        setCookie('dbs_notif_error', 'yes');
        notifyChange();
        console.warn('Notification removal could not be saved.');
        return false;
      }
    });
  };

  window.dbsNotifSetSchedule = function (time) {
    if (!isHalfHourTime(time)) {
      return Promise.reject(new Error('Choose a reminder time on the hour or half hour'));
    }
    function saveLocally() {
      try { localStorage.setItem('dbs_notif_time', time); } catch (error) {}
    }
    return serialize(async function () {
      if (!supported || Notification.permission !== 'granted' ||
          getCookie('dbs_notif_registered') !== 'yes') {
        saveLocally();
        return { savedLocally: true };
      }
      var changed = notificationSchedule();
      changed.notificationTime = time;
      await register(false, changed);
      saveLocally();
      notifyChange();
      return { savedLocally: false };
    });
  };

  if (!supported || Notification.permission === 'denied' ||
      getCookie('dbs_notif') === 'no') return;
  if (Notification.permission === 'granted' &&
      getCookie('dbs_notif_registered') === 'yes') {
    serialize(function () { return register(false); }).catch(function () {
      console.warn('Notification refresh is pending.');
    });
    return;
  }
  var previousError = getCookie('dbs_notif_error');
  if (previousError === 'push-service' || previousError === 'yes') {
    window.setTimeout(function () {
      showBanner();
      setBannerState('failure', new Error(
        previousError === 'push-service' ? 'push service error' : 'previous setup error'
      ));
    }, 2000);
    return;
  }
  window.setTimeout(showBanner, 2000);
})();

