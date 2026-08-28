import {
  codecs,
  createShareScenes,
  field,
} from '@pzehrel/share-scenes'

interface Filter {
  readonly region: string
  readonly levels: readonly number[]
}

const share = createShareScenes({
  search: {
    params: {
      channel: field(codecs.enum(['share', 'direct', 'timeline'])),
      enabled: field(codecs.boolean({ trueValue: '1', falseValue: '0' })),
      tags: field(codecs.array(codecs.string)),
      filter: field(codecs.json<Filter>()),
    },
  },
})

const built = share.scenes.search.buildUrl({
  channel: 'share',
  enabled: true,
  tags: ['new user', 'vip'],
  filter: { region: 'east', levels: [1, 2] },
}, {
  baseUrl: 'https://example.com/search',
})

if (built.ok) {
  const decoded = share.scenes.search.decode(built.url)

  if (decoded.ok) {
    const { channel, enabled, tags, filter } = decoded.params
    void { channel, enabled, tags, filter }
  }
}
