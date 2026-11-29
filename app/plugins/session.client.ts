// Takes the write token from the landing redirect (`#token=<t>`) before the
// board's first request, then drops it from the address bar. Nuxt's router
// replays the address it started with on its first navigation, so the drop
// goes through the router: after any navigation that still carries it, and
// once the app is mounted in case that navigation already happened.
export default defineNuxtPlugin((nuxtApp) => {
  if (!takeSessionToken(window.location.href, window.localStorage)) return
  const router = useRouter()
  const drop = async () => {
    const route = router.currentRoute.value
    if (!route.hash.startsWith('#token=')) return
    await router.replace({ path: route.path, query: route.query, hash: '' })
  }
  router.afterEach(() => void drop())
  nuxtApp.hook('app:mounted', async () => {
    await router.isReady()
    await drop()
  })
})
