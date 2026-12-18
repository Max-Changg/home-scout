// A local MCP Apps host for the integration test. Requests go to the real server.
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'

async function rpc(method, params = {}) {
  const response = await fetch('/mcp', {
    method: 'POST',
    headers: { accept: 'text/event-stream, application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const { result, error } = await response.json()
  if (error) throw Error(error.message)
  return result
}
async function boot() {
  const { tools } = await rpc('tools/list')
  const { contents } = await rpc('resources/read', { uri: tools[0]._meta.ui.resourceUri })
  const frame = document.querySelector('iframe')
  const host = new AppBridge(
    null,
    { name: 'Test host', version: '1.0' },
    { serverTools: {}, updateModelContext: {}, openLinks: {} },
  )
  host.oncalltool = async (params) => {
    const result = await rpc('tools/call', params)
    if (window.delayAction) {
      window.delayAction = false
      window.context = result.structuredContent
      await new Promise((resolve) => {
        window.releaseAction = resolve
      })
    }
    return result
  }
  host.onupdatemodelcontext = (params) => {
    if (window.context?.revision > params.structuredContent.revision) window.regressed = true
    window.context = params.structuredContent
    return {}
  }
  host.onrequestdisplaymode = ({ mode }) => {
    host.setHostContext({ displayMode: mode })
    return { mode }
  }
  host.oninitialized = async () => {
    window.runSearch = async (action) => {
      const { searchId, revision } = window.context || {}
      const args = { searchId, revision, ...action }
      const result = await rpc('tools/call', { name: 'home_search', arguments: args })
      if (result.isError) throw Error(result.content[0].text)
      window.context = result.structuredContent
      await host.sendToolInput({ arguments: args })
      await host.sendToolResult(result)
    }
    await window.runSearch(
      window.initial ?? { type: 'refine', criteria: { minBeds: 3 }, preferences: { near: 'tennis' } },
    )
  }
  await host.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow))
  frame.srcdoc = contents[0].text
}
boot()
