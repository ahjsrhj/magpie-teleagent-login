/**
 * 离线测试：账号级直连/代理选择与请求包装。
 */
import { test, expect } from 'bun:test'
import { normalizeNetwork, withNetwork, browserProxyArgs } from '../lib/network.mjs'

test('normalizeNetwork：直连别名归为 direct，其余归为 proxy', () => {
  expect(normalizeNetwork('direct')).toBe('direct')
  expect(normalizeNetwork('none')).toBe('direct')
  expect(normalizeNetwork('off')).toBe('direct')
  expect(normalizeNetwork('直连')).toBe('direct')
  expect(normalizeNetwork('proxy')).toBe('proxy')
  expect(normalizeNetwork('')).toBe('proxy')
  expect(normalizeNetwork(undefined)).toBe('proxy')
})

test('withNetwork：直连显式传 proxy 空串，走代理保持 Magpie 默认', async () => {
  const seen = []
  const baseFetch = async (_url, init) => {
    seen.push(init)
    return new Response('{}')
  }
  await withNetwork('direct', baseFetch)('https://example.test', { method: 'POST' })
  await withNetwork('proxy', baseFetch)('https://example.test', { method: 'POST' })
  expect(seen[0]).toEqual({ method: 'POST', proxy: '' })
  expect(seen[1]).toEqual({ method: 'POST' })
})

test('browserProxyArgs：只有直连给 Chromium 加 --no-proxy-server', () => {
  expect(browserProxyArgs('direct')).toEqual(['--no-proxy-server'])
  expect(browserProxyArgs('proxy')).toEqual([])
  expect(browserProxyArgs(undefined)).toEqual([])
})
