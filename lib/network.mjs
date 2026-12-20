/**
 * 账号级网络选择：直连或沿用 Magpie 的代理。
 */

export function normalizeNetwork(value) {
  const text = String(value ?? '').trim().toLowerCase()
  if (text === 'direct' || text === 'none' || text === 'off' || text === '直连') return 'direct'
  return 'proxy'
}

export function networkPrompt() {
  return {
    type: 'select',
    key: 'network',
    message: '先选择网络方式：直连不经过 Magpie 配置的代理，直接访问 TeleAgent；走代理使用 Magpie 为该供应商/账号配置的代理（没有则使用全局代理），浏览器登录窗口沿用系统代理。',
    options: [
      { label: '直连', value: 'direct', hint: '直接访问 agent.teleai.com.cn；代理重置连接时选这个' },
      { label: '走代理', value: 'proxy', hint: '使用 Magpie 的全局或供应商/账号代理；浏览器窗口沿用系统代理' },
    ],
  }
}

export function withNetwork(network, doFetch = globalThis.fetch) {
  if (normalizeNetwork(network) !== 'direct') return doFetch
  return (input, init) => doFetch(input, { ...(init ?? {}), proxy: '' })
}

export function browserProxyArgs(network) {
  return normalizeNetwork(network) === 'direct' ? ['--no-proxy-server'] : []
}
