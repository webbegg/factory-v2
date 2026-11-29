// Takes the write token from the landing redirect (`#token=<t>`) and keeps it
// once POST /api/session (a write the guard checks, so it needs the token)
// accepts it, then drops it from the address bar. Nuxt's router replays the
// address it started with on its first navigation, so the drop goes through
// the router, once, after that navigation (a router hook that drops on every
// navigation hangs the tab).
export default defineNuxtPlugin(async (nuxtApp) => {
  const accepted = (token: string) => $fetch('/api/session', { method: 'POST', body: {}, headers: { [SESSION_HEADER]: token } }).then(() => true, () => false)
  if (!await takeSessionToken(window.location.href, window.localStorage, accepted)) return
  const router = useRouter()
  nuxtApp.hook('app:mounted', async () => {
    await router.isReady()
    const route = router.currentRoute.value
    if (route.hash.startsWith('#token=')) await router.replace({ path: route.path, query: route.query, hash: '' })
  })
})
