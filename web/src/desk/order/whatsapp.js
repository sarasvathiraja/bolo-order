// Open the distributor's WhatsApp with the update typed. The tab is opened during the click so pop-up
// blockers allow it; if the browser still blocks it, we say so and give a link instead of leaving the page.
export async function openWhatsAppUpdate(getLink) {
  let w = null
  try { w = window.open('', '_blank') } catch { w = null }
  try {
    const { link, text } = await getLink()
    if (!w || w.closed) return { blocked: true, link, text }
    w.location = link
    return { blocked: false, link, text }
  } catch (e) {
    try { w?.close() } catch { /* already closed */ }
    throw e
  }
}
