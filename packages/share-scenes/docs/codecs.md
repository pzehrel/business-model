# 字段 Codec

字段 codec 负责业务值与 URL 参数字符串之间的双向转换：

```text
业务值 -- serialize --> string 或 string[] -- URLSearchParams --> URL
业务值 <-- parse ----- string[] <------------- URLSearchParams
```

codec 不负责百分号编码。`buildUrl()` 把序列化结果交给 `URLSearchParams`，因此不要在 `serialize()` 中调用 `encodeURIComponent()`；接收端得到的字符串也已经由 URL API 解码。

## 字段声明方式

```ts
import { codecs, defineFieldCodec, field, lazyField } from '@pzehrel/share-scenes'

field<string>()                         // 必填字符串
field(codecs.number)                    // 必填数字
field(codecs.enum(['share', 'direct'])) // 必填字符串联合类型
field('share')                          // 可覆盖的静态字符串默认值
field(false)                            // 标准 true / false 布尔值
field(false, codecs.boolean({
  trueValue: 'Y',
  falseValue: 'N',
}))                                     // 自定义布尔协议
lazyField(() => getChannel())           // 延迟字符串默认值
lazyField(() => Date.now(), codecs.number)
```

无 codec 的静态默认值支持 `string`、有限 `number`、`boolean`、`bigint`、`null` 和 `undefined`。无 codec 的 `field<T>()` 与 `lazyField()` 只面向字符串；对象、数组、日期和其他类型必须提供显式 codec。

`null` 和 `undefined` 不会传给 codec：它们表示删除或不写入该字段。`false`、`0`、`0n` 和空字符串都是有效值。

## 内置 Codec

| API | URL 表示 | 解析约束 |
| --- | --- | --- |
| `codecs.string` | 原始字符串 | 必须恰好一个值 |
| `codecs.number` | 十进制字符串 | 必须是非空的有限数字 |
| `codecs.bigint` | 整数字符串 | 必须能由 `BigInt()` 解析 |
| `codecs.boolean(options?)` | 默认 `true` / `false` | 只接受配置的真假文本，两者必须不同 |
| `codecs.enum(values)` | 允许的字符串原值 | 至少一个值，所有值必须唯一 |
| `codecs.array(itemCodec, options?)` | 默认重复参数，可配置分隔符 | 每个元素必须序列化成一个非空字符串 |
| `codecs.json<T>()` | JSON 字符串 | 使用 `JSON.parse()`，不执行领域校验 |

这些 codec 也可以通过 `stringCodec`、`numberCodec`、`bigintCodec`、`booleanCodec()`、`enumCodec()`、`arrayCodec()` 和 `jsonCodec()` 单独导入。

## Enum / One-of 字符串

`codecs.enum()` 从字符串字面量数组推断联合类型，并在构建和解码两侧校验取值：

```ts
const channelCodec = codecs.enum(['share', 'direct', 'timeline'])

const share = createShareScenes({
  landing: {
    params: {
      channel: field(channelCodec),
    },
  },
})

share.scenes.landing.buildUrl({ channel: 'direct' })
// channel 的类型为 'share' | 'direct' | 'timeline'
```

空集合、重复定义、构建时的非法值和解码时的未知字符串都会失败。它只处理 URL 中的单个字符串字段；对象联合、判别联合和跨字段约束仍应由业务 schema 层处理。

## Boolean 自定义真假值

```ts
const enabledCodec = codecs.boolean({
  trueValue: '1',
  falseValue: '0',
})

const share = createShareScenes({
  landing: {
    params: {
      enabled: field(enabledCodec),
    },
  },
})
```

`false` 会序列化为 `0`，不会被当成空值。解析到其他文本会返回 `scene.decode()` 的 `parse` 错误，而不是静默转换成 false。

## 数组与重复参数

数组默认使用重复参数，元素分别由 item codec 处理：

```ts
const tagsCodec = codecs.array(codecs.string)

tagsCodec.serialize(['new user', 'vip'])
// ['new user', 'vip'] → ?tags=new+user&tags=vip
```

重复参数不会被提前拼接，`URLSearchParams` 会分别编码每个元素。`getInfo()` 和 `analyze()` 的 `searchParamValues`、`hashParamValues`、`allParamValues` 会保留全部值；原有单值属性仍返回同名字段的最后一个值。

协议要求单参数时可以配置分隔符：

```ts
const tagsCodec = codecs.array(codecs.string, { separator: '|' })
// ['new', 'vip'] → ?tags=new%7Cvip
```

为保证可逆，元素序列化结果不能包含分隔符。空数组使用一个空参数值表示，空字符串元素不受支持；需要同时表达空数组、空字符串、任意分隔符内容或对象数组时，使用 `codecs.json<T[]>()`。

## JSON 对象

```ts
interface Filter {
  readonly region: string
  readonly levels: readonly number[]
}

const filterCodec = codecs.json<Filter>()

const share = createShareScenes({
  search: {
    params: {
      filter: field(filterCodec),
    },
  },
})
```

JSON 文本会由 `URLSearchParams` 自动编码。循环引用、根值 `undefined` 和包含 bigint 的对象会导致构建错误。`JSON.parse()` 成功只说明语法有效，不表示对象可信；权限、字段范围和领域 schema 仍由业务层验证。

## 自定义 Codec

`defineFieldCodec()` 为自定义实现添加运行时标记，并校验 `serialize()` / `parse()` 是否存在：

```ts
const isoDateCodec = defineFieldCodec<Date>({
  serialize: value => value.toISOString(),
  parse: ([value]) => {
    const date = new Date(value ?? '')
    if (Number.isNaN(date.valueOf())) throw new TypeError('Invalid ISO date')
    return date
  },
})
```

`serialize()` 必须返回字符串或字符串数组。异常会成为对应 `params`、`hashParams` 或 `defaultParams` 构建错误；`parse()` 异常会成为带 `field` 和 `position` 的 `SceneDecodeError`。

## 解码场景参数

`scene.decode(url?)` 先检查场景是否匹配，再使用静态字段表上的 codec 解码：

```ts
const result = share.scenes.search.decode(incomingUrl)

if (!result.ok) {
  reportDecodeError(result.error)
}
else {
  const filter = result.params.filter
  const raw = result.raw
}
```

成功结果中的 `params` 和 `hashParams` 是按字段声明推断的可选属性，因为外部 URL 可能省略字段。缺少 required 字段返回 `requiredParams`；URL 不属于该场景返回 `notMatched`；codec 拒绝输入返回 `parse`。

整体参数工厂只提供构建时的动态值，没有稳定的字段 codec schema，因此 `decode()` 不执行这些工厂，也不为其结果生成类型化字段。需要往返解码的参数应使用静态字段表和 `lazyField()`。
