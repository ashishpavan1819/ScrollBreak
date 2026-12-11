// Read only YouTube's signed-in account context. A creator's page, video owner,
// login index and visible @mentions are never evidence of the viewer's identity.
function viewerContext(scripts) {
  let viewer = '';
  for (const script of scripts) {
    const text = script.textContent || '';
    for (const match of text.matchAll(/\bytcfg\.set\(\s*(\{[\s\S]*?\})\s*\)\s*;/g)) {
      try {
        const config = JSON.parse(match[1]);
        if (config.LOGGED_IN === false) return '';
        if (config.LOGGED_IN !== true || typeof config.DATASYNC_ID !== 'string') continue;
        const id = config.DATASYNC_ID;
        if (!/^[-\w.]+\|\|[-\w.]*$/.test(id) || (viewer && viewer !== id)) return '';
        viewer = id;
      } catch {}
    }
  }
  return viewer;
}
async function viewerDigest(scripts) {
  const id = viewerContext(scripts);
  if (!id) return '';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
}
