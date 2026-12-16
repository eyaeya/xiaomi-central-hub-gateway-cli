# 家庭运维、设备时序和媒体

[Agent 使用指南](../../skills/xgg-rule-authoring/references/household.md) 包含输入示例、变更确认、覆盖限制及恢复。除本机单帧外均先校验所选米家家庭。协议 schema 见 `packages/core/src/schemas/household.ts`、`cloud-app.ts`、`cloud.ts`；[合成响应](../../fixtures/responses/household/synthetic.json) 由 `tests/contract/cloud-household.test.ts` 注册。下表中普通米家 RPC 沿用现有云端签名、授权、解密、字节上限和业务信封，fixture 记录解包后的 result。媒体单独校验信封。

## 设备与自动化

| 命令 | 请求与检查 |
| --- | --- |
| cloud device move | POST /homeroom/bind_device_to_room，参数 id 为同家庭房间 ID，移回默认房间传家庭 ID，另传 did、home_owner。实测成功 result 为空字符串（RoomBindingAck）。写前确认家庭房间清单完整，去缓存重新查询归属，不依赖 ACK。 |
| cloud device snapshot | POST /miotspec/prop/get，最多 300 台、4000 属性，每批 20 个 did/siid/piid 三元组，默认 datasource 2。CloudPropertiesResult 匹配身份及值类型。设备清单、采集起止、records、gaps、unmatched 分开，无法保证全屋同一瞬间。 |
| cloud device capabilities/control、set | 读取实时 MIoT 规格。EventSpec 补事件键。角色只有在匹配唯一属性时才能控制，按原生枚举、范围、步长校验。control 核对原值后调用 POST /miotspec/prop/set。set 兼容只写属性。一次写入，最多三次直读，分列协议回执与状态匹配。 |
| cloud scene settings/edit/rename/delete/copy、cloud automation patch/copy | 沿用 AppSceneService 的 GetSimpleSceneList、GetSceneList、Edit、Delete。读取规则定义的存储格式，写入看 AppPatch。手动场景使用 app_version 19、edit_from 1、value_format 1。common_use、common_used_roomIds、enable_push、icon_url、手动触发器 extra_json.voice_alias.alias 分别控制显示页、通知、图标及别名。局部变更带版本确认，不变区段保留原编码；复制 scene_id 为字符串 0，停用，不继承旧创建时间。读回同家庭、类别、ID、启用、定义与保留元数据。 |
| cloud scene run-device | 不调用整场景运行接口，只解析同一实际设备可分离、零延时、protocol_type 为数字 2 的 set_properties；按顺序执行，遇到状态漂移停止。 |
| cloud device migrate | 仅支持与新设备型号、规范相同或能由留存定义及新目录严格确认的直接引用。App 每张卡复核输入或动作。指定网关时同时读取 listRules/getRule，要求同 URN 非 ghost，走网关图校验、快照、upsertGraph 及读回。组和房间品类单列排除。失败只报告当前项和进度，不自动重放或覆盖其他修改。 |

创建和完整编辑返回 duplicates、unverified。按同家庭名称或同类别可比较行为检查；设备动作顺序、参数、延时、触发、条件、时段参与，忽略展示名和循环来源时间戳。名称或行为冲突阻止提交，专用 copy 明确创建副本。不能证明任意两种异构卡等价。

## 时序数据

- POST /user/get_user_device_data，did、type 为 prop 或 event、key、time_start、time_end、limit。DeviceSeries 和 HistoryValues，value 为编码数组，事件允许空数组。设备数据窗口左开右闭，请求减一秒补起点。最多 1000 行一页，满页同秒边界标缺口。
- POST /v2/user/statistics 使用 CloudStatisticsRequest/Result。实测 stat_day_v3 上限 300，左闭右开，补终点一秒。按最早样本向前续读，CLI 统一为闭区间。每源最多 20 页，总预算 100 页。stat_day_v3 不能证明每日累计量。analyze 采用 SeriesList，仅用户明确单位、倍率及区间或累计计量语义时报告已观测用量；复位、重复时刻、缺页均抑制用量。算术均值未按时间加权。

## 摄像头

- 固定 HTTPS GET app.business.smartcamera.api.mijia.tech/common/app/get/eventlist，使用米家 Cookie 和 GET 签名。did、model、beginTime/endTime 为毫秒窗口，region CN，limit 字符串 50。CameraEvents 校验 data.thirdPartPlayUnits、isContinue 和 nextTime。单页可能超过 50 条，最多接受 2000 条、20 页。通过事件指纹去重，按匿名文件组整理 timeline。isAlarm=false 仍可能有人形活动。组内 startDuration、offset 不作为持续时间。首次、末次观测分别报告，结束未知为 null。
- 固定 HTTPS GET app.processor.smartcamera.api.mijia.tech/common/app/v1/img，使用同设备的事件引用、随机 16 字节 segmentIv 与 MIOT-REQUEST-MODEL。最多 4 MiB，必要时 AES-128-CBC 解密并校验 JPEG 结构，私有文件独占创建。只输出路径、来源、事件时间，无原始存储 ID 或媒体 URL。
- 可选本机 go2rtc GET /api/frame.jpeg，固定本机回环 1984 端口，只接受已配置别名，不带米家凭据，不跟随重定向。receivedAt 是接收时间。无需新建录像、回放或对讲服务。

## 小爱音乐

GET account.xiaomi.com/pass/serviceLogin 使用已有账号会话请求 micoapi，MusicLogin 保留 nonce 的十进制原文；只向 api2.mina.mi.com 的 HTTPS 地址交换临时令牌，禁重定向。GET /admin/v2/device_list?master=0 通过 MusicDevices 与所选 DID 唯一匹配。POST /remote/ubus 表单 deviceId、path=mediaplayer、method、message(JSON)。MusicEnvelope、MusicReply 双层校验。player_get_play_status 解析 MusicStatus，队列可能只含当前窗口。按音箱代际使用 POST /aivs3/audio/info 或 /music/song_info，每组 20 个 ID，MusicTitles 仅提取文字元数据。

控制分别用 player_play_operation、player_set_volume、player_set_positon（协议原拼写，毫秒）、player_play_index（从 0 开始）、player_play_url。每次指令前私有审计，控制后查询状态。仅音量直接比较，其他播放变化需结合曲目和进度核验。未知结果不补发。任何授权、媒体地址、原始图片和用户数据均不得收入 fixture。

## 实时单帧与播放中队列补验

`cloud camera frame --home-id … --did … --out …` 与本机 --stream 入口互斥。设备必须在所选家庭内且在线。POST /v2/device/miss_get_vendor 复用米家签名与授权，输入 did、一次性 app_pubkey、support_vendors。校验 CameraSession，仅处理 vendor 4，服务器列表仅从本次响应解出。UDP 中继按阶段限时，校验 CameraAccepted，独立重排命令与画面分片，限制窗口、字节和包数。无音频，收到一幅可解码图像后结束会话，失败也尝试停止并关闭。图像通过标准管道交给本机 FFmpeg 生成 JPEG，独占私有文件，返回 live-camera、receivedAt 和 codec。没有使用历史图回退。实际成功样本均为 HEVC。会话数据、地址、媒体和凭据不得打印或进入夹具。Zod 见 packages/core/src/schemas/cloud-frame.ts，[合成信封](../../fixtures/responses/household/camera-session.json) 由 cloud-frame.test.ts 验证。

`cloud speaker music status/queue` 通过 audio_id 关联元数据，nowPlaying 提供当前曲目和毫秒进度，queue 保留播放器回报的顺序及重复曲目。播放中实测 1、暂停实测 2。切歌用 ID、跳转用进度复查。外链播放可能清空队列并保留播放状态码，不能以此证明实播。

实测两款音箱的播放、暂停、切歌、指定队列项、音量和进度。单台实测外部 HTTPS 音效，经使用者确认有声，原队列字段消失。不能保证恢复之前的队列。

查重将触发组 express 的 0 和 1 视为任一触发（本地实测），条件组合、提交及读回比较不变。设备输入卡的展示名不参与等价判定，DID、型号、条件值仍需匹配。手动场景迁移以实际提交体核对保存元数据，忽略请求标志 edit_from。控制序列出错时 error.details 提供 completedSteps（已确认项的序号与快照）、当前 index、stage、snapshot、attempted 和剩余数量。授权异常保留云端认证域。
