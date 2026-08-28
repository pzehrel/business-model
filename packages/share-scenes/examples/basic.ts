import {
  createShareScenes,
  codecs,
  field,
  lazyField,
} from '@pzehrel/share-scenes'

const share = createShareScenes({
  home: {},
  referral: {
    params: {
      invitationId: field<string>(),
      channel: field('share'),
      timestamp: lazyField(() => Date.now(), codecs.number),
    },
    hash: '#/invitation',
    data: {
      title: 'Invitation',
      imageUrl: 'https://example.com/share.png',
    },
  },
}, {
  defaultParams: () => ({
    campaign: 'q4',
    inviter: undefined as string | undefined,
  }),
  sensitiveFields: ['accessToken', 'authorization'],
  getCurrentUrl: () => 'https://example.com/activity',
})

const result = share.buildUrl(share.sceneKeys.referral, {
  invitationId: 'invitation-001',
})

if (result.ok) {
  const incoming = share.analyze(result.url)

  if (incoming.ok && incoming.currentScene === share.sceneKeys.referral) {
    const decoded = share.scenes.referral.decode(incoming.url)
    const invitationId = decoded.ok ? decoded.params.invitationId : undefined

    if (invitationId) {
      await share.scenes.referral.runOnce(
        () => Promise.resolve(),
        { key: invitationId },
      )
    }
  }
}
