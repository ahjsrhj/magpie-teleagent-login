/**
 * TeleAgent 上游地址与协议常量。
 * 模型目录不再静态内置，统一由 lib/catalog.mjs 从网页 model-options 获取。
 */
import { ACCEPTED_EFFORTS, DEFAULT_EFFORT } from './effort.mjs'

export const TELEAI_ACCEPTED_EFFORTS = ACCEPTED_EFFORTS
export const TELEAI_DEFAULT_EFFORT = DEFAULT_EFFORT

export const TELEAI_ORIGIN = 'https://agent.teleai.com.cn'
export const TELEAI_API_PREFIX = '/superCowork/sapi'
export const TELEAI_CHAT_PATH = '/api/v1/chat/completions'
export const TELEAI_BASE_URL = TELEAI_ORIGIN + TELEAI_API_PREFIX + '/api/v1'
export const TELEAI_SIGNED_PATH = TELEAI_API_PREFIX + TELEAI_CHAT_PATH
export const TELEAI_ROUTE_TARGET = 'ops-gateway'

/**
 * 请求头 X-App-Version 的默认值（参与签名）。
 * 取上游客户端当前版本；上游改版时只改这一处。
 */
export const DEFAULT_APP_VERSION = '3.0.1'
