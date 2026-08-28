import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
  createShareScenes,
  codecs,
  defineFieldCodec,
  field,
  lazyField,
} from '../src/index'

function unwrap(result: ReturnType<ReturnType<typeof createShareScenes>['buildUrl']>): string {
  expect(result.ok).toBe(true)
  if (!result.ok) {
    throw new Error(result.error.message)
  }
  return result.url
}

describe('outgoing URL construction', () => {
  it('builds and round-trips typed search and hash scenes', () => {
    const share = createShareScenes({
      referral: {
        params: {
          invitationId: field<string>(),
          channel: field('share'),
          timestamp: lazyField(() => 100, codecs.number),
        },
        hashParams: {
          tab: field('detail'),
        },
        hash: '#/invitation',
      },
    }, {
      defaultParams: {
        campaign: field('q4'),
      },
      getCurrentUrl: () => 'https://example.com/activity?keep=1#/old?oldHash=1',
    })

    const url = unwrap(share.scenes.referral.buildUrl({ invitationId: 'I-001' }))
    const parsed = new URL(url)

    expect(parsed.searchParams.get('share_scene')).toBe('referral')
    expect(parsed.searchParams.get('invitationId')).toBe('I-001')
    expect(parsed.searchParams.get('channel')).toBe('share')
    expect(parsed.searchParams.get('timestamp')).toBe('100')
    expect(parsed.searchParams.get('campaign')).toBe('q4')
    expect(parsed.searchParams.get('keep')).toBe('1')
    expect(parsed.hash).toContain('#/invitation?')
    expect(parsed.hash).toContain('tab=detail')
    expect(parsed.hash).toContain('oldHash=1')

    expect(share.scenes.referral.match(url)).toBe(true)
    expect(share.getCurrentScene(url)).toBe('referral')
    expect(share.scenes.referral.getInfo(url)?.hashParams.tab).toBe('detail')
  })

  it('returns both an incomplete URL and an error when required parameters are missing', () => {
    const share = createShareScenes({
      referral: { params: { invitationId: field<string>() } },
    }, {
      getCurrentUrl: () => 'https://example.com/',
    })
    const unsafeBuild = share.scenes.referral.buildUrl as (
      params?: Record<string, unknown>,
    ) => ReturnType<typeof share.scenes.referral.buildUrl>
    const result = unsafeBuild()

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.stage).toBe('requiredParams')
      if ('url' in result) {
        expect(result.error.fields).toEqual(['invitationId'])
        expect(new URL(result.url).searchParams.get('share_scene')).toBe('referral')
        expect(new URL(result.url).searchParams.has('invitationId')).toBe(false)
        expectTypeOf(result.url).toEqualTypeOf<string>()
      }
    }
  })

  it('supports an explicitly lenient required-parameter policy', () => {
    const share = createShareScenes({
      referral: { params: { invitationId: field<string>() } },
    }, {
      requiredParamPolicy: 'omit',
      getCurrentUrl: () => 'https://example.com/',
    })
    const unsafeBuild = share.scenes.referral.buildUrl as (
      params?: Record<string, unknown>,
    ) => ReturnType<typeof share.scenes.referral.buildUrl>
    const result = unsafeBuild()

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(new URL(result.url).searchParams.has('invitationId')).toBe(false)
    }
  })

  it('removes stale declared values from the base URL when final values are nullish', () => {
    const share = createShareScenes({
      home: {
        params: {
          inviter: field<string | undefined>(undefined),
        },
        hashParams: {
          agentNo: field<string | undefined>(undefined),
        },
      },
    })
    const url = unwrap(share.scenes.home.buildUrl(undefined, {
      baseUrl: 'https://example.com/?inviter=stale&keep=1#/page?agentNo=stale&keepHash=1',
    }))

    expect(new URL(url).searchParams.has('inviter')).toBe(false)
    expect(new URL(url).searchParams.get('keep')).toBe('1')
    expect(new URL(url).hash).not.toContain('agentNo=')
    expect(new URL(url).hash).toContain('keepHash=1')
  })

  it('removes configured sensitive fields from both parameter locations', () => {
    const share = createShareScenes({ home: {} }, {
      sensitiveFields: ['accessToken', 'authorization'],
    })
    const url = unwrap(share.scenes.home.buildUrl(undefined, {
      baseUrl: 'https://example.com/?accessToken=secret#/page?authorization=secret&keep=1',
    }))

    expect(url).not.toContain('secret')
    expect(url).toContain('keep=1')
  })

  it('returns staged failures from parameter, hash, and base URL factories', () => {
    const parameterError = new Error('session unavailable')
    const share = createShareScenes({
      paramsFailure: {
        params: () => {
          throw parameterError
        },
      },
      hashFailure: {
        hash: () => {
          throw new Error('route unavailable')
        },
      },
      baseFailure: {},
    }, {
      getCurrentUrl: () => {
        throw new Error('location unavailable')
      },
    })

    const paramsResult = share.scenes.paramsFailure.buildUrl()
    const hashResult = share.scenes.hashFailure.buildUrl(undefined, {
      baseUrl: 'https://example.com/',
    })
    const baseResult = share.scenes.baseFailure.buildUrl()

    expect(paramsResult.ok ? null : paramsResult.error.stage).toBe('params')
    expect(paramsResult.ok ? null : paramsResult.error.cause).toBe(parameterError)
    expect(hashResult.ok ? null : hashResult.error.stage).toBe('hash')
    expect(baseResult.ok ? null : baseResult.error.stage).toBe('baseUrl')
  })
})

describe('incoming URL analysis', () => {
  it('keeps registry convenience methods aligned with a custom scene parameter', () => {
    const share = createShareScenes({
      首页: { scene: 'home-v1', scenePosition: 'hash' },
    }, {
      sceneParamName: 'entry_scene',
    })
    const url = unwrap(share.buildUrl(share.sceneKeys.首页, undefined, {
      baseUrl: 'https://example.com/#/',
    }))

    expect(share.is(share.sceneKeys.首页, url)).toBe(true)
    expect(share.getScene(url)).toBe('home-v1')
    expect(share.getAllParams(url).entry_scene).toBe('home-v1')
    expect(share.getMatchingScenes(url)).toEqual(['首页'])
  })

  it('reports all matches and ambiguity without hiding definition order', () => {
    const share = createShareScenes({
      first: { match: params => params.channel === 'agent' },
      second: { match: params => params.channel === 'agent' },
      other: {},
    })
    const result = share.analyze('https://example.com/?channel=agent')

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.currentScene).toBe('first')
      expect(result.matchingScenes).toEqual(['first', 'second'])
      expect(result.ambiguous).toBe(true)
    }
  })

  it('returns structured invalid URL and predicate failures', () => {
    const invalidUrlShare = createShareScenes({ home: {} })
    const predicateError = new Error('flag store unavailable')
    const predicateShare = createShareScenes({
      referral: {
        when: () => {
          throw predicateError
        },
      },
    })

    const invalid = invalidUrlShare.analyze('/relative')
    const predicate = predicateShare.analyze('https://example.com/?share_scene=referral')

    expect(invalid.ok ? null : invalid.error.stage).toBe('url')
    expect(predicate.ok ? null : predicate.error.stage).toBe('when')
    expect(predicate.ok ? null : predicate.error.sceneKey).toBe('referral')
    expect(predicate.ok ? null : predicate.error.cause).toBe(predicateError)
  })

  it('keeps compatibility queries non-throwing for malformed external input', () => {
    const share = createShareScenes({ home: {} })

    expect(share.scenes.home.match('/relative')).toBe(false)
    expect(share.scenes.home.getInfo('/relative')).toBeNull()
    expect(share.getCurrentScene('/relative')).toBeNull()
    expect(share.getMatchingScenes('/relative')).toEqual([])
    expect(share.getScene('/relative')).toBeNull()
    expect(share.getAllParams('/relative')).toEqual({})
  })

  it('supports injected current URLs without a browser window', () => {
    const share = createShareScenes({ home: {} }, {
      getCurrentUrl: () => new URL('https://example.com/?share_scene=home'),
    })

    expect(share.scenes.home.match()).toBe(true)
    expect(share.getCurrentScene()).toBe('home')
  })

  it('preserves search and hash boundaries with hash taking merge precedence', () => {
    const share = createShareScenes({ home: { scenePosition: 'hash' } })
    const info = share.scenes.home.getInfo(
      'https://example.com/?id=search#/page?share_scene=home&id=hash&next=/a?tab=1',
    )

    expect(info?.searchParams.id).toBe('search')
    expect(info?.hashParams.id).toBe('hash')
    expect(info?.allParams.id).toBe('hash')
    expect(info?.hashParams.next).toBe('/a?tab=1')
  })

  it('uses stable compact transport identifiers for non-ASCII scene keys', () => {
    const share = createShareScenes({ 首页: {}, 'home-page': {}, homeV2: {} })

    expect(share.scenes.首页.scene).toMatch(/^[a-f0-9]{8}$/)
    expect(share.scenes['home-page'].scene).toMatch(/^[a-f0-9]{8}$/)
    expect(share.scenes.homeV2.scene).toBe('homeV2')
  })
})

describe('field codecs', () => {
  it('infers enum unions and rejects unknown values in both directions', () => {
    const channelCodec = codecs.enum(['share', 'direct', 'timeline'])
    const scene = createShareScenes({
      landing: { params: { channel: field(channelCodec) } },
    }).scenes.landing

    const result = scene.buildUrl({ channel: 'direct' }, {
      baseUrl: 'https://example.com/',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      const decoded = scene.decode(result.url)
      expect(decoded.ok && decoded.params.channel).toBe('direct')
      if (decoded.ok) {
        expectTypeOf(decoded.params.channel)
          .toEqualTypeOf<'share' | 'direct' | 'timeline' | undefined>()
      }
    }

    const unsafeBuild = scene.buildUrl as (
      params: Record<string, unknown>,
      options: { readonly baseUrl: string },
    ) => ReturnType<typeof scene.buildUrl>
    const invalidBuild = unsafeBuild({ channel: 'unknown' }, {
      baseUrl: 'https://example.com/',
    })
    expect(invalidBuild.ok ? null : invalidBuild.error.stage).toBe('params')

    const invalidInput = scene.decode(
      'https://example.com/?share_scene=landing&channel=unknown',
    )
    expect(invalidInput.ok ? null : invalidInput.error).toMatchObject({
      stage: 'parse',
      field: 'channel',
    })

    expect(() => codecs.enum([])).toThrow('at least one')
    expect(() => codecs.enum(['share', 'share'])).toThrow('unique')
  })

  it('round-trips custom booleans, repeated arrays, JSON objects, and inferred numbers', () => {
    const enabledCodec = codecs.boolean({ trueValue: 'Y', falseValue: 'N' })
    const tagsCodec = codecs.array(codecs.string)
    const share = createShareScenes({
      filters: {
        params: {
          enabled: field(false, enabledCodec),
          tags: field(tagsCodec),
          filter: field(codecs.json<{ readonly region: string, readonly level: number }>()),
          page: field(1),
        },
      },
    }, {
      getCurrentUrl: () => 'https://example.com/',
    })

    const url = unwrap(share.scenes.filters.buildUrl({
      enabled: false,
      tags: ['a b', 'x&y'],
      filter: { region: '华东', level: 2 },
    }))
    const parsed = new URL(url)
    expect(parsed.searchParams.get('enabled')).toBe('N')
    expect(parsed.searchParams.getAll('tags')).toEqual(['a b', 'x&y'])
    expect(parsed.searchParams.get('filter')).toBe('{"region":"华东","level":2}')
    expect(parsed.searchParams.get('page')).toBe('1')

    const decoded = share.scenes.filters.decode(url)
    expect(decoded.ok).toBe(true)
    if (decoded.ok) {
      expect(decoded.params).toEqual({
        enabled: false,
        tags: ['a b', 'x&y'],
        filter: { region: '华东', level: 2 },
        page: 1,
      })
      expectTypeOf(decoded.params.enabled).toEqualTypeOf<boolean | undefined>()
      expectTypeOf(decoded.params.tags).toEqualTypeOf<readonly string[] | undefined>()
    }
  })

  it('supports delimited arrays and rejects ambiguous item values', () => {
    const tagsCodec = codecs.array(codecs.string, { separator: '|' })
    const scene = createShareScenes({
      search: { params: { tags: field(tagsCodec) } },
    }, {
      getCurrentUrl: () => 'https://example.com/',
    }).scenes.search

    const result = scene.buildUrl({ tags: ['first', 'second'] })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(new URL(result.url).searchParams.getAll('tags')).toEqual(['first|second'])
      expect(scene.decode(result.url)).toMatchObject({
        ok: true,
        params: { tags: ['first', 'second'] },
      })
    }

    const ambiguous = scene.buildUrl({ tags: ['first|second'] })
    expect(ambiguous.ok ? null : ambiguous.error.stage).toBe('params')

    const empty = scene.buildUrl({ tags: [] })
    expect(empty.ok).toBe(true)
    if (empty.ok) {
      expect(new URL(empty.url).searchParams.get('tags')).toBe('')
      expect(scene.decode(empty.url)).toMatchObject({ ok: true, params: { tags: [] } })
    }
  })

  it('supports custom codecs and reports structured parse failures', () => {
    const dateCodec = defineFieldCodec<Date>({
      serialize: value => value.toISOString(),
      parse: ([value]) => {
        const date = new Date(value ?? '')
        if (Number.isNaN(date.valueOf())) throw new TypeError('Invalid date')
        return date
      },
    })
    const share = createShareScenes({
      report: {
        params: {
          date: field(dateCodec),
          enabled: field(codecs.boolean({ trueValue: '1', falseValue: '0' })),
        },
      },
    })
    const date = new Date('2026-08-28T00:00:00.000Z')
    const url = unwrap(share.scenes.report.buildUrl({ date, enabled: true }, {
      baseUrl: 'https://example.com/',
    }))

    const decoded = share.scenes.report.decode(url)
    expect(decoded.ok && decoded.params.date).toEqual(date)

    const invalid = share.scenes.report.decode(
      'https://example.com/?share_scene=report&date=invalid&enabled=1',
    )
    expect(invalid.ok ? null : invalid.error).toMatchObject({
      stage: 'parse',
      field: 'date',
      position: 'search',
    })
  })

  it('preserves repeated raw values and reports missing required fields while decoding', () => {
    const share = createShareScenes({
      referral: {
        params: {
          invitationId: field<string>(),
          tags: field(codecs.array(codecs.string)),
        },
      },
    })
    const url = 'https://example.com/?share_scene=referral&tags=a&tags=b'
    const analysis = share.analyze(url)
    expect(analysis.ok && analysis.searchParamValues.tags).toEqual(['a', 'b'])

    const decoded = share.scenes.referral.decode(url)
    expect(decoded.ok ? null : decoded.error).toMatchObject({
      stage: 'requiredParams',
      fields: ['invitationId'],
    })
  })
})

describe('scene data and consumption lifecycle', () => {
  it('keeps static function data distinct from dynamic data factories', () => {
    const staticFunction = () => 'payload'
    let version = 0
    const share = createShareScenes({
      staticData: { data: staticFunction },
      dynamicData: { dataFactory: () => ({ version: ++version }) },
      noData: {},
    })

    expect(share.scenes.staticData.getData()).toBe(staticFunction)
    expect(share.scenes.dynamicData.getData()).toEqual({ version: 1 })
    expect(share.scenes.dynamicData.getData()).toEqual({ version: 2 })
    expectTypeOf(share.scenes.noData.getData()).toEqualTypeOf<undefined>()
  })

  it('offers a safe data result when a dynamic factory fails', () => {
    const error = new Error('metadata unavailable')
    const share = createShareScenes({
      referral: {
        dataFactory: () => {
          throw error
        },
      },
    })

    expect(share.scenes.referral.tryGetData()).toEqual({ ok: false, error })
    expect(() => share.scenes.referral.getData()).toThrow(error)
  })

  it('isolates consumption by business identity and supports atomic sync claims', () => {
    const scene = createShareScenes({ referral: {} }).scenes.referral

    expect(scene.consumeOnce('invitation-1')).toBe(true)
    expect(scene.consumeOnce('invitation-1')).toBe(false)
    expect(scene.consumeOnce('invitation-2')).toBe(true)
    expect(scene.getConsumption('invitation-1')).toMatchObject({
      status: 'consumed',
      consumed: true,
      count: 1,
    })
    expect(scene.getConsumption()).toMatchObject({ status: 'idle', count: 0 })
    expect(scene.resetConsumption('invitation-1')).toBe(true)
    expect(scene.getConsumption('invitation-1').status).toBe('idle')
  })

  it('retains counting compatibility and can reset all idle keys', () => {
    const scene = createShareScenes({ referral: {} }).scenes.referral

    expect(scene.consume().count).toBe(1)
    expect(scene.consume().count).toBe(2)
    expect(scene.consume('I-2').count).toBe(1)
    expect(scene.resetAllConsumptions()).toBe(true)
    expect(scene.getConsumption().status).toBe('idle')
    expect(scene.getConsumption('I-2').status).toBe('idle')
  })

  it('deduplicates concurrent async flows and consumes only after success', async () => {
    const scene = createShareScenes({ referral: {} }).scenes.referral
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const task = vi.fn(async () => gate)

    const first = scene.runOnce(task, { key: 'invitation-1' })
    const second = scene.runOnce(task, { key: 'invitation-1' })
    await vi.waitFor(() => expect(task).toHaveBeenCalledTimes(1))
    expect(scene.getConsumption('invitation-1').status).toBe('running')
    expect(scene.resetConsumption('invitation-1')).toBe(false)

    release()
    await expect(first).resolves.toEqual({ status: 'completed', shared: false })
    await expect(second).resolves.toEqual({ status: 'completed', shared: true })
    expect(scene.getConsumption('invitation-1').status).toBe('consumed')
    await expect(scene.runOnce(task, { key: 'invitation-1' }))
      .resolves.toEqual({ status: 'skipped', reason: 'consumed' })
  })

  it('leaves a failed async flow retryable', async () => {
    const scene = createShareScenes({ referral: {} }).scenes.referral
    const error = new Error('modal failed')

    await expect(scene.runOnce(() => Promise.reject(error), { key: 'I-1' })).rejects.toBe(error)
    expect(scene.getConsumption('I-1').status).toBe('idle')
    await expect(scene.runOnce(() => undefined, { key: 'I-1' }))
      .resolves.toEqual({ status: 'completed', shared: false })
  })
})

describe('configuration and compile-time contracts', () => {
  it('rejects invalid static definitions during registry creation', () => {
    expect(() => createShareScenes({
      first: { scene: 'same' },
      second: { scene: 'same' },
    })).toThrow('duplicate scene value')

    expect(() => createShareScenes({
      broken: {
        params: { id: field<string>() },
        hashParams: { id: field<string>() },
      },
    })).toThrow('duplicate fields')

    expect(() => createShareScenes({ home: {} }, {
      sensitiveFields: ['share_scene'],
    })).toThrow('sensitiveFields cannot contain')
  })

  it('reports conflicts produced only by dynamic parameter factories', () => {
    const share = createShareScenes({
      broken: {
        params: () => ({ id: 'search' }),
        hashParams: () => ({ id: 'hash' }),
      },
    }, {
      getCurrentUrl: () => 'https://example.com/',
    })
    const result = share.scenes.broken.buildUrl()

    expect(result.ok ? null : result.error.stage).toBe('hashParams')
  })

  it('infers required, default, lazy, shared, and data types', () => {
    const share = createShareScenes({
      referral: {
        params: {
          invitationId: field<string>(),
          channel: field('share'),
        },
        hashParams: {
          tab: lazyField(() => 'detail' as const),
        },
        data: { title: 'Invitation' },
      },
    }, {
      defaultParams: {
        campaign: field('q4'),
      },
      getCurrentUrl: () => 'https://example.com/',
    })

    share.scenes.referral.buildUrl({ invitationId: 'I-1' })
    share.scenes.referral.buildUrl({ invitationId: 'I-1', campaign: 'other' })
    share.buildUrl(share.sceneKeys.referral, { invitationId: 'I-1', tab: 'detail' })
    expectTypeOf(share.scenes.referral.getData()).toEqualTypeOf<{ title: string }>()

    if (false) {
      // @ts-expect-error invitationId is required
      share.scenes.referral.buildUrl()
      // @ts-expect-error unknown fields do not enter the public build contract
      share.scenes.referral.buildUrl({ invitationId: 'I-1', token: 'secret' })
      // @ts-expect-error invitationId must be a string
      share.scenes.referral.buildUrl({ invitationId: 1 })
      // @ts-expect-error object fields require an explicit codec
      field({ id: 'object' })
      // @ts-expect-error non-string lazy fields require an explicit codec
      lazyField(() => Date.now())
    }
  })
})
