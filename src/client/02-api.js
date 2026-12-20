    /* ---------------- HTTP helpers ---------------- */
    async function apiGet(path) {
      const res = await fetch(API + '/' + path, { headers: { accept: 'application/json' } });
      const json = await res.json().catch(() => ({ ok: false, error: 'bad json' }));
      if (!json.ok) throw new Error(json.error || 'HTTP ' + res.status);
      return json.value;
    }
    async function apiPost(path, body) {
      const res = await fetch(API + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
      const json = await res.json().catch(() => ({ ok: false, error: 'bad json' }));
      if (!json.ok) throw new Error(json.error || 'HTTP ' + res.status);
      return json.value;
    }
