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
  const name = window.tool ?? 'home_search'
  // The compact fallback is still a resource, but data-only chat edits don't request a view.
  const uri =
    name === 'home_search'
      ? (await rpc('resources/list')).resources.find((resource) => resource.name === 'home-map')?.uri
      : (await rpc('tools/list')).tools.find((tool) => tool.name === name)?._meta?.ui?.resourceUri
  if (!uri) throw Error('Missing app resource for ' + name)
  const { contents } = await rpc('resources/read', { uri })
  const frame = document.querySelector('iframe')
  const host = new AppBridge(
    null,
    { name: 'Test host', version: '1.0' },
    { serverTools: {}, updateModelContext: {}, openLinks: {}, message: { text: {} } },
  )
  host.oncalltool = async (params) => {
    const result = await rpc('tools/call', params)
    if (window.delayAction && params.name === 'home_search') {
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
  host.onmessage = ({ content }) => {
    window.chatMessage = content[0].text
    return {}
  }
  host.onrequestdisplaymode = ({ mode }) => {
    host.setHostContext({ displayMode: mode })
    return { mode }
  }
  host.oninitialized = async () => {
    async function render(args) {
      const result = await rpc('tools/call', { name, arguments: args })
      if (result.isError) throw Error(result.content[0].text)
      // For the dashboard and questions, observe only context sent back by the app.
      if (name === 'home_search') window.context = result.structuredContent
      await host.sendToolInput({ arguments: args })
      await host.sendToolResult(result)
    }
    if (name !== 'home_search') return render(window.initial)
    window.runSearch = (action) => {
      const { searchId, revision } = window.context || {}
      return render({ searchId, revision, ...action })
    }
    await window.runSearch(
      window.initial ?? { type: 'refine', criteria: { minBeds: 3 }, preferences: { near: 'tennis' } },
    )
  }
  await host.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow))
  frame.srcdoc = contents[0].text
}
boot()
