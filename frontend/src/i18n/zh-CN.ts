// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  ClipVerificationStep,
  LocalizedNotice,
  Notice,
  ShortcutActionId,
  StillFormat,
  StreamAction,
  StreamKind,
  TaskPhase,
} from "../core/contract.ts";

export interface Dictionary {
  appName: string;
  appTagline: string;
  simulatedBadge: string;
  simulatedBanner: string;
  openMedia: string;
  mediaOpen: {
    probing: string;
    indexing: string;
    preview: string;
    seeking: string;
    noVideo: string;
    frameLimit: (frames: number) => string;
    indexed: (frames: number) => string;
    percent: (value: number) => string;
    exportPending: string;
    hostMissing: string;
  };
  indexOptions: {
    mode: string;
    onDemand: string;
    full: string;
    modeHelp: string;
    pendingOrdinal: string;
    confirmedTime: string;
    timeline: string;
    seekFailed: string;
    expand: string;
    buildFull: string;
    cacheTitle: string;
    cacheUsage: (used: string, limit: string) => string;
    clearCache: string;
    cacheError: string;
    settingsError: string;
  };
  settings: string;
  about: string;
  language: string;
  devSimToggle: string;
  unknown: string;
  none: string;
  close: string;
  cancel: string;
  confirm: string;
  save: string;
  apply: string;
  reset: string;
  copy: string;
  copied: string;
  browse: string;
  retry: string;
  details: string;
  emptyStateTitle: string;
  emptyStateHint: string;
  workspace: {
    preview: string;
    export: string;
    timecode: string;
    advanced: string;
    editExport: string;
    chooseFolder: string;
    sectionTarget: string;
    sectionFormat: string;
    sectionDestination: string;
    inspectorSettings: string;
    inspectorPlan: string;
    inspectorTasks: string;
    timelineLabel: string;
  };
  panelResize: string;
  dropNotFixture: string;
  panelPreviewTitle: string;
  panelExportTitle: string;
  toasts: {
    markedIn: (frame: number) => string;
    markedOut: (frame: number) => string;
    settingsSaved: string;
    taskStarted: (taskId: string) => string;
    taskCancelled: (taskId: string) => string;
    copied: string;
    streamSwitched: (index: number) => string;
    indexCompleted: string;
    grabbedFrame: (label: string) => string;
  };
  mediaSummary: {
    container: string;
    size: string;
    duration: string;
    videoStreams: string;
    audioStreams: string;
    subtitleStreams: string;
    coversAndAttachments: string;
    chapters: string;
    activeVideoStream: string;
    technicalDetails: string;
    hideDetails: string;
    streamSummaryCompact: (v: number, a: number, s: number, c: number) => string;
    streamIndex: string;
    kind: string;
    codec: string;
    resolution: string;
    pixelFormat: string;
    timeBase: string;
    language: string;
    title: string;
    colorspace: string;
    hdrMetadata: string;
    sarDar: string;
    rotation: string;
    sampleRate: string;
    channels: string;
    sha256: string;
    toolVersion: string;
  };
  streamKinds: Record<StreamKind, string>;
  streamKindShort: Record<StreamKind, string>;
  preview: {
    fitMode: string;
    originalMode: string;
    recenter: string;
    panHint: string;
    panLeft: string;
    panUp: string;
    panDown: string;
    panRight: string;
    audioTrack: string;
    subtitlesToggle: string;
    subtitlesNeverBurned: string;
    accuracyConfirmed: string;
    accuracyPending: string;
    copyFrame: string;
    fullscreen: string;
    exitFullscreen: string;
    previewOnlyNotice: string;
  };
  transport: {
    firstFrame: string;
    prevStep: string;
    play: string;
    pause: string;
    nextStep: string;
    lastFrame: string;
    markIn: string;
    markOut: string;
    jumpTo: string;
    grabCurrentFrame: string;
    precisionMs: string;
    precisionUs: string;
    frameCounter: string;
    unknownTotal: string;
    indexedThrough: string;
    indexPartialBadge: string;
    indexCompleteBadge: string;
    stepGearLabel: string;
    stepGearFrames: string;
    ptsLabel: string;
  };
  timeline: {
    title: string;
    frameLabel: (number: number) => string;
    zoomOut: string;
    zoomIn: string;
    zoomReset: string;
    keyframeHint: string;
    unindexedRegion: string;
    inMarker: string;
    outMarker: string;
    empty: string;
    pagePrev: string;
    pageNext: string;
    pageRange: (first: number, last: number) => string;
  };
  exportPanel: {
    modeStill: string;
    modeClip: string;
    targetMode: string;
    targetSingle: string;
    targetBatch: string;
    targetInterval: string;
    addressKindLabel: string;
    addressKindFrame: string;
    addressKindTime: string;
    useCurrentFrame: string;
    targetInputLabel: string;
    batchHint: string;
    intervalStart: string;
    intervalEnd: string;
    intervalStep: string;
    stillMode: string;
    losslessImageMode: string;
    nativePixelsMode: string;
    stillFormat: string;
    stillFormatPngHdrLabel: string;
    stillFormatDescPngSdr: string;
    stillFormatDescPngHdr: string;
    stillFormatDescPngHdrUnsupported: string;
    stillFormatDescSdrOnly: string;
    stillFormatDescRaw: string;
    stillFormatDescRawRpu: string;
    stillFormatUnavailableTitle: string;
    switchToRaw: string;
    switchToHdrPng: string;
    switchToStill: string;
    hdrPngHint: string;
    rpuHint: string;
    allowDuplicates: string;
    allowDuplicatesHint: string;
    clipStart: string;
    clipEnd: string;
    clipMode: string;
    streamCopyMode: string;
    frameAccurateMode: string;
    container: string;
    videoEncoder: string;
    encoderAuto: string;
    streamSelection: string;
    referenceStreamLocked: string;
    clipDolbyHint: string;
    clipProfile81ReadyBadge: string;
    clipProfile81ReadyTitle: string;
    clipProfile7Badge: string;
    clipProfile7Title: string;
    clipProfile7Hint: string;
    clipUnavailableBadge: string;
    clipContainerUnsupportedTitle: string;
    clipContainerUnsupportedHint: string;
    clipSourceUnsupportedTitle: string;
    clipSourceUnsupportedHint: string;
    clipNeedsFullIndexTitle: string;
    clipNeedsFullIndexHint: string;
    clipIndexLimitHint: string;
    clipAudioUnsupportedHint: string;
    clipAudioMultipleHint: string;
    clipScope: string;
    streamRetain: string;
    streamExclude: string;
    streamSeparate: string;
    outputDirectory: string;
    noDefaultOutputDir: string;
    setDefaultDir: string;
    validationLevel: string;
    validationDefault: string;
    validationDeep: string;
    runPreflight: string;
    preflightStale: string;
    mappedFrameHint: (frame: number, time: string) => string;
    inclusiveCountHint: (first: number, last: number, count: number) => string;
  };
  stillFormats: Record<StillFormat, string>;
  planCard: {
    title: string;
    empty: string;
    statusReady: string;
    statusUsed: string;
    statusNeedsConfirmation: string;
    statusBlocked: string;
    requestedRange: string;
    actualRange: string;
    exclusiveEnd: string;
    rangeEvidenceEstimated: string;
    rangeEvidenceVerified: string;
    framesCount: string;
    remuxNoReencode: string;
    remuxPreservesRpu: string;
    willReencodeBanner: string;
    streamPlan: string;
    aacCopy: (index: number, packets: number, rate: number, channels: number) => string;
    warnings: string;
    confirmationsTitle: string;
    confirmationsHint: string;
    filenamePreview: string;
    sequenceNote: string;
    expectedOutputs: string;
    startExport: string;
    confirmRemaining: (count: number) => string;
    staleReason: string;
    usedReason: string;
    blockedReason: string;
  };
  streamActions: Record<StreamAction, string>;
  tasks: {
    title: string;
    empty: string;
    clipVerification: Record<ClipVerificationStep, string>;
    verifiedFrames: (completed: number, total: number) => string;
    speed: string;
    eta: string;
    cancelTask: string;
    commitLocked: string;
    retryTask: string;
    viewLog: string;
    simulatedNotice: string;
    writtenFiles: string;
    outputPaths: string;
    globalNumbers: string;
    validationLabel: string;
    validationSimulated: string;
    clipResult: (first: number, last: number, count: number) => string;
    aacVerified: (count: number) => string;
    copyLog: string;
  };
  taskPhases: Record<TaskPhase, string>;
  pathPicker: {
    openFileTitle: string;
    selectDirTitle: string;
    currentPath: string;
    goUp: string;
    go: string;
    emptyDir: string;
    openSelectedFile: string;
    selectCurrentDir: string;
    directoryType: string;
    fileType: string;
    keyboardHint: string;
  };
  jumpDialog: {
    title: string;
    modeFrame: string;
    modeTime: string;
    inputLabel: string;
    placeholderFrame: string;
    placeholderTime: string;
    jumpAction: string;
  };
  clipboardDialog: {
    title: string;
    body: string;
    conversionNote: string;
    noSequenceNote: string;
    confirmCopy: string;
  };
  settingsDialog: {
    title: string;
    tabGeneral: string;
    tabShortcuts: string;
    tabStorage: string;
    localeLabel: string;
    precisionLabel: string;
    defaultOutputDir: string;
    defaultValidation: string;
    shortcutAction: string;
    shortcutKey: string;
    shortcutPressKey: string;
    shortcutConflict: string;
    resetShortcuts: string;
    storageSimBanner: string;
    storageRootTitle: string;
    storageBuckets: {
      cache: string;
      logs: string;
      temp: string;
      protectedData: string;
    };
    clearCacheBtn: string;
    clearCacheDone: string;
  };
  aboutDialog: {
    copyFailed: string;
    title: string;
    purpose: string;
    developerLabel: string;
    licenseLabel: string;
    versionLabel: string;
    compileWeekLabel: string;
    toolVersionLabel: string;
    mockBlankValue: string;
    viewLicense: string;
    thirdPartyTitle: string;
    copyDiagnostics: string;
  };
  devSim: {
    title: string;
    partialIndex: string;
    finishIndex: string;
    previewLatency: string;
    reopenSource: string;
    advanceTask: string;
    forceFail: string;
    forceInterrupt: string;
    noActiveTask: string;
  };
  shortcutNames: Record<ShortcutActionId, string>;
  formatNotice: (notice: Notice) => LocalizedNotice;
}

export const zhCN: Dictionary = {
  appName: "Frame Clipper",
  appTagline: "精确静帧提取与无损视频片段截取",
  simulatedBadge: "模拟数据",
  simulatedBanner: "当前使用模拟数据，预览与导出不会读写本地文件。",
  openMedia: "打开媒体",
  mediaOpen: {
    probing: "正在读取视频信息",
    indexing: "正在建立帧索引",
    preview: "正在准备首帧预览",
    seeking: "正在定位",
    noVideo: "该文件没有可预览的视频流。",
    frameLimit: (frames) => `已索引前 ${frames.toLocaleString("zh-CN")} 帧。其余帧暂不可定位。`,
    indexed: (frames) => `已读取 ${frames.toLocaleString("zh-CN")} 帧`,
    percent: (value) => `约 ${value}%`,
    exportPending: "此版本可预览和定位视频帧。静帧和视频文件导出仍在开发。",
    hostMissing: "请通过 FrameClipper.exe 启动。",
  },
  indexOptions: {
    mode: "索引方式",
    onDemand: "按需索引",
    full: "完整索引",
    modeHelp: "按需索引在定位时读取附近的帧。完整索引在后台扫描当前视频流。",
    pendingOrdinal: "全片帧号待确定",
    confirmedTime: "时间已核验的预览帧",
    timeline: "按时间定位",
    seekFailed: "在已扫描范围内无法确认目标帧。",
    expand: "继续扩大扫描",
    buildFull: "为当前视频建立完整索引",
    cacheTitle: "索引缓存",
    cacheUsage: (used, limit) => `已用 ${used} MiB，上限 ${limit} MiB`,
    clearCache: "清理索引缓存",
    cacheError: "无法读取或清理索引缓存。",
    settingsError: "无法保存设置。",
  },
  settings: "设置",
  about: "关于",
  language: "语言",
  devSimToggle: "模拟调试",
  unknown: "未知",
  none: "无",
  close: "关闭",
  cancel: "取消",
  confirm: "确认",
  save: "保存",
  apply: "应用",
  reset: "恢复默认",
  copy: "复制",
  copied: "已复制",
  browse: "浏览",
  retry: "重试",
  details: "详情",
  emptyStateTitle: "打开视频，查看每一帧",
  emptyStateHint: "定格一帧，或标记一段视频。导出前可以先检查结果。",
  workspace: {
    preview: "预览",
    export: "导出",
    timecode: "时间码",
    advanced: "更多选项",
    editExport: "导出设置",
    chooseFolder: "选择输出目录",
    sectionTarget: "目标与范围",
    sectionFormat: "格式与规则",
    sectionDestination: "输出位置",
    inspectorSettings: "导出设置",
    inspectorPlan: "预检方案",
    inspectorTasks: "任务队列",
    timelineLabel: "时间轴",
  },
  panelResize: "调整预览区宽度",
  dropNotFixture: "模拟模式仅包含示例文件 C:\\FrameClipperFixtures\\Theater.mkv，暂不支持外部拖放文件。",
  panelPreviewTitle: "预览与时间线",
  panelExportTitle: "静帧与视频导出",
  toasts: {
    markedIn: (frame) => `已设起点：第 ${frame} 帧`,
    markedOut: (frame) => `已设终点：第 ${frame} 帧`,
    settingsSaved: "设置已保存",
    taskStarted: (taskId) => `已加入任务队列：${taskId}`,
    taskCancelled: (taskId) => `已取消任务：${taskId}`,
    copied: "已复制到剪贴板",
    streamSwitched: (index) => `已切换活动视频流至 #${index}`,
    indexCompleted: "帧索引已完成",
    grabbedFrame: (label) => `已填入静帧目标：${label}`,
  },
  mediaSummary: {
    container: "容器",
    size: "大小",
    duration: "时长",
    videoStreams: "时序视频",
    audioStreams: "音轨",
    subtitleStreams: "字幕轨",
    coversAndAttachments: "封面/附件",
    chapters: "章节",
    activeVideoStream: "活动视频流",
    technicalDetails: "技术详情",
    hideDetails: "收起详情",
    streamSummaryCompact: (v, a, s, c) => `${v} 视 / ${a} 音 / ${s} 字 / ${c} 封/附`,
    streamIndex: "流索引",
    kind: "类型",
    codec: "编码",
    resolution: "分辨率",
    pixelFormat: "像素格式",
    timeBase: "时间基",
    language: "语言",
    title: "标题",
    colorspace: "色彩空间",
    hdrMetadata: "HDR 元数据",
    sarDar: "SAR / DAR",
    rotation: "旋转",
    sampleRate: "采样率",
    channels: "声道",
    sha256: "SHA-256",
    toolVersion: "探测工具",
  },
  streamKinds: {
    video: "时序视频",
    audio: "音频",
    subtitle: "字幕",
    attached_picture: "附加封面",
    attachment: "附件",
    data: "数据",
    unknown: "未知",
  },
  streamKindShort: {
    video: "视",
    audio: "音",
    subtitle: "字",
    attached_picture: "封",
    attachment: "附",
    data: "数",
    unknown: "?",
  },
  preview: {
    fitMode: "适应",
    originalMode: "100%",
    recenter: "居中",
    panHint: "100% 原始像素，拖拽或点按平移",
    panLeft: "向左平移",
    panUp: "向上平移",
    panDown: "向下平移",
    panRight: "向右平移",
    audioTrack: "预览音轨",
    subtitlesToggle: "字幕",
    subtitlesNeverBurned: "字幕预览（不影响导出）",
    accuracyConfirmed: "已确认",
    accuracyPending: "待确认",
    copyFrame: "复制帧",
    fullscreen: "全屏",
    exitFullscreen: "退出全屏",
    previewOnlyNotice: "预览显示设置不影响导出结果",
  },
  transport: {
    firstFrame: "首帧",
    prevStep: "上一档位",
    play: "播放",
    pause: "暂停",
    nextStep: "下一档位",
    lastFrame: "末帧",
    markIn: "起点",
    markOut: "终点",
    jumpTo: "跳转",
    grabCurrentFrame: "抓取当前帧",
    precisionMs: "毫秒 ms",
    precisionUs: "微秒 μs",
    frameCounter: "帧",
    unknownTotal: "未知",
    indexedThrough: "已索引至",
    indexPartialBadge: "部分索引",
    indexCompleteBadge: "索引完成",
    stepGearLabel: "步进档位",
    stepGearFrames: "帧",
    ptsLabel: "PTS",
  },
  timeline: {
    title: "帧时间线",
    frameLabel: (number) => `第 ${number} 帧`,
    zoomOut: "缩小",
    zoomIn: "放大",
    zoomReset: "重置",
    keyframeHint: "关键帧候选",
    unindexedRegion: "未索引区域",
    inMarker: "起点",
    outMarker: "终点",
    empty: "打开媒体后显示精确帧时间线",
    pagePrev: "上一页",
    pageNext: "下一页",
    pageRange: (first, last) => `第 ${first}-${last} 帧`,
  },
  exportPanel: {
    modeStill: "静帧提取",
    modeClip: "视频截取",
    targetMode: "提取范围",
    targetSingle: "单帧",
    targetBatch: "批量列表",
    targetInterval: "固定间隔",
    addressKindLabel: "定位方式",
    addressKindFrame: "帧号",
    addressKindTime: "时间",
    useCurrentFrame: "取当前帧",
    targetInputLabel: "目标位置",
    batchHint: "每行或逗号分隔输入帧号（如 1, f:3）或时间（如 0.250, 00:00:00.250）",
    intervalStart: "起始",
    intervalEnd: "结束",
    intervalStep: "步长",
    stillMode: "静帧模式",
    losslessImageMode: "无损图像模式",
    nativePixelsMode: "原生像素模式",
    stillFormat: "输出格式",
    stillFormatPngHdrLabel: "PNG（16 位 HDR）",
    stillFormatDescPngSdr: "无损 RGB 图像，保留原始尺寸",
    stillFormatDescPngHdr: "16 位 RGB，保留支持的 HDR 静态色彩信息，不内嵌 RPU",
    stillFormatDescPngHdrUnsupported: "需要经确认的 10 位 BT.2020/PQ 基本层",
    stillFormatDescSdrOnly: "仅支持 SDR",
    stillFormatDescRaw: "保留原生解码像素与伴随 JSON 元数据",
    stillFormatDescRawRpu: "保留原生像素与 JSON；校验通过的 RPU 另存为 .rpu",
    stillFormatUnavailableTitle: "当前所选静帧格式不可用于此视频",
    switchToRaw: "切换到原生像素 RAW",
    switchToHdrPng: "切换到 16 位 HDR PNG",
    switchToStill: "切换到静帧提取",
    hdrPngHint: "16 位 HDR PNG 保留支持的 HDR 静态色彩信息（BT.2020/PQ、cICP / mDCV / cLLI），但不内嵌 Dolby Vision RPU，也不执行 Dolby Vision 渲染。",
    rpuHint: "PNG 与 RAW 均不内嵌 Dolby Vision RPU；选中帧通过校验的 RPU 会另存为同名 .rpu 和 .json 文件。",
    allowDuplicates: "保留重复映射帧",
    allowDuplicatesHint: "默认去重并保持首次出现顺序",
    clipStart: "起始位置",
    clipEnd: "结束位置",
    clipMode: "截取模式",
    streamCopyMode: "Stream Copy（流复制）",
    frameAccurateMode: "Frame Accurate（精确帧）",
    container: "目标封装",
    videoEncoder: "视频编码",
    encoderAuto: "自动（匹配源编码）",
    streamSelection: "流选择与策略",
    referenceStreamLocked: "当前参考流",
    clipDolbyHint: "支持含 HDR10 兼容基本层的 Dolby Vision Profile 8.1 HEVC MP4 原码截片（不重编码），可保留码流中的逐帧 RPU。",
    clipProfile81ReadyBadge: "可执行预检",
    clipProfile81ReadyTitle: "Dolby Vision Profile 8.1 原码截片",
    clipProfile7Badge: "Profile 7 不支持",
    clipProfile7Title: "不支持 Dolby Vision Profile 7 截片",
    clipProfile7Hint: "暂不支持 Dolby Vision Profile 7 截片。可切换到静帧提取查看此来源可用的格式。",
    clipUnavailableBadge: "当前源暂不可截片",
    clipContainerUnsupportedTitle: "当前封装容器暂不支持原码截片",
    clipContainerUnsupportedHint: "当前视频流为 Dolby Vision Profile 8.1，但原码截片目前仅支持非 QuickTime 的 MP4 封装，不会静默转封或重编码。",
    clipSourceUnsupportedTitle: "当前视频暂不支持原码截片",
    clipSourceUnsupportedHint: "当前版本的原码截片仅支持含 HDR10 兼容基本层的 Dolby Vision Profile 8.1 HEVC MP4（可保留逐帧 RPU），其他格式不会静默转换。如需导出当前画面，请使用静帧提取。",
    clipNeedsFullIndexTitle: "截片预检前需建立完整索引",
    clipNeedsFullIndexHint: "请先为当前视频建立完整索引以确认起止帧边界。",
    clipIndexLimitHint: "当前视频已达到 500,000 帧索引上限，无法确认完整索引，因此暂不可执行原码截片。",
    clipAudioUnsupportedHint: "需要 MP4 中的 48 kHz AAC-LC 音轨，时间基为 1/48000，声道布局为单声道或立体声。",
    clipAudioMultipleHint: "最多保留一条 AAC 音轨，请排除其余音轨。",
    clipScope: "请从 IDR 帧开始，在下一个 IDR 的前一帧或视频末帧结束。首尾均对齐时可保留一条 48 kHz AAC-LC 音轨。",
    streamRetain: "保留",
    streamExclude: "排除",
    streamSeparate: "独立导出",
    outputDirectory: "输出目录",
    noDefaultOutputDir: "尚未设置默认输出目录",
    setDefaultDir: "设为默认目录",
    validationLevel: "验证级别",
    validationDefault: "默认验证",
    validationDeep: "深度验证",
    runPreflight: "执行导出预检",
    preflightStale: "参数已变化，请重新预检。",
    mappedFrameHint: (frame, time) => `映射至第 ${frame} 帧 (${time})`,
    inclusiveCountHint: (first, last, count) => `预计范围：#${first} → #${last}，共 ${count} 帧（含首尾）`,
  },
  stillFormats: {
    png: "PNG（默认）",
    bmp: "BMP",
    tiff: "TIFF",
    jxl: "JPEG XL",
    webp: "WebP（无损）",
    ppm: "PPM",
    pam: "PAM",
    exr: "OpenEXR",
    raw: "RAW（原始像素 + JSON）",
  },
  planCard: {
    title: "导出计划与预检结果",
    empty: "调整参数后，点击“执行导出预检”查看导出方案。",
    statusReady: "预检通过",
    statusUsed: "已使用",
    statusNeedsConfirmation: "需确认差异",
    statusBlocked: "无法导出",
    requestedRange: "请求范围",
    actualRange: "实际可行范围",
    exclusiveEnd: "（不含结束时刻）",
    rangeEvidenceEstimated: "估计边界（执行时验证）",
    rangeEvidenceVerified: "已验证边界",
    framesCount: "帧",
    remuxNoReencode: "仅重新封装 / 不重编码",
    remuxPreservesRpu: "原码复制（不重编码），保留码流中的逐帧 Dolby Vision RPU",
    willReencodeBanner: "将重编码",
    streamPlan: "逐流处理计划",
    aacCopy: (index, packets, rate, channels) =>
      `轨道 #${index} 将原码复制 ${packets} 个完整的 ${rate / 1000} kHz AAC 包（${channels === 1 ? "单声道" : "立体声"}）。`,
    warnings: "提示与限制",
    confirmationsTitle: "需要确认",
    confirmationsHint: "确认以下变化后即可开始导出：",
    filenamePreview: "输出命名预览",
    sequenceNote: "{sequence} 将在导出时按全局序号自动填入",
    expectedOutputs: "预计主输出数",
    startExport: "开始导出",
    confirmRemaining: (count) => `还有 ${count} 项待确认`,
    staleReason: "参数已修改，请重新预检",
    usedReason: "如需再导出，请重新预检。",
    blockedReason: "请先调整上方不兼容设置",
  },
  streamActions: {
    copy: "直接复制",
    native_pixels: "保留原生像素",
    remux: "重新封装（不重编码）",
    lossless_encode: "无损重编码",
    lossy_encode: "有损重编码",
    retime: "重定时",
    separate: "独立导出",
    exclude: "排除",
    unsupported: "不支持",
  },
  tasks: {
    title: "任务队列",
    empty: "暂无导出任务",
    clipVerification: {
      video_packets: "正在检查视频包",
      video_reference: "正在解码源视频参考帧",
      video_frames: "正在逐帧比对视频",
      audio: "正在校验音频",
    },
    verifiedFrames: (completed, total) => `已验证 ${completed} / ${total} 帧`,
    speed: "速度",
    eta: "预计剩余",
    cancelTask: "取消任务",
    commitLocked: "正在写入，暂不可取消",
    retryTask: "重新预检并重试",
    viewLog: "日志与结果",
    simulatedNotice: "模拟导出完成",
    writtenFiles: "已写入的文件",
    outputPaths: "输出路径",
    globalNumbers: "全局序号",
    validationLabel: "验证状态",
    validationSimulated: "模拟验证",
    clipResult: (first, last, count) => `已验证第 ${first}–${last} 帧，共 ${count} 帧，保留源编码`,
    aacVerified: (count) => `已核对 ${count} 个 AAC 包和解码音频`,
    copyLog: "复制诊断日志",
  },
  taskPhases: {
    queued: "排队中",
    preflight: "预检中",
    awaiting_confirmation: "等待确认",
    running: "导出中",
    verifying: "验证中",
    committing: "写入文件中",
    succeeded: "已完成",
    failed: "失败",
    cancelled: "已取消",
    interrupted: "已中断",
  },
  pathPicker: {
    openFileTitle: "打开媒体文件",
    selectDirTitle: "选择输出目录",
    currentPath: "当前路径",
    goUp: "上级目录",
    go: "转到",
    emptyDir: "此目录为空",
    openSelectedFile: "打开文件",
    selectCurrentDir: "选择当前目录",
    directoryType: "文件夹",
    fileType: "媒体文件",
    keyboardHint: "↑/↓ 选择 | Enter 进入或打开 | Backspace 返回上级",
  },
  jumpDialog: {
    title: "跳转到指定时间或帧",
    modeFrame: "帧号（从 1 开始）",
    modeTime: "相对时间（秒或 HH:MM:SS.mmm）",
    inputLabel: "目标值",
    placeholderFrame: "例如 3",
    placeholderTime: "例如 0.250 或 00:00:00.250",
    jumpAction: "跳转",
  },
  clipboardDialog: {
    title: "复制当前帧到剪贴板",
    body: "将当前帧以位图格式复制到剪贴板。",
    conversionNote: "剪贴板会转为 RGB 位图（非原始像素数据），不生成文件且不占用导出序号。",
    noSequenceNote: "",
    confirmCopy: "确认复制",
  },
  settingsDialog: {
    title: "设置",
    tabGeneral: "常规与目录",
    tabShortcuts: "快捷键",
    tabStorage: "存储与缓存",
    localeLabel: "界面语言",
    precisionLabel: "时间显示精度",
    defaultOutputDir: "固定默认输出目录",
    defaultValidation: "默认验证级别",
    shortcutAction: "操作",
    shortcutKey: "按键绑定",
    shortcutPressKey: "请按下按键…",
    shortcutConflict: "存在快捷键冲突",
    resetShortcuts: "恢复全部默认",
    storageSimBanner: "演示模式下，清理仅作用于当前模拟会话。",
    storageRootTitle: "程序数据目录",
    storageBuckets: {
      cache: "帧索引与预览缓存",
      logs: "历史日志",
      temp: "临时文件",
      protectedData: "设置与导出序号（清理时保留）",
    },
    clearCacheBtn: "清理缓存",
    clearCacheDone: "缓存已清理，设置与导出序号未受影响。",
  },
  aboutDialog: {
    copyFailed: "无法写入剪贴板。",
    title: "关于 Frame Clipper",
    purpose: "专注于按实际解码帧进行精确静帧提取与无损视频片段截取的开源桌面工具。",
    developerLabel: "开发者",
    licenseLabel: "开源许可证",
    versionLabel: "软件版本",
    compileWeekLabel: "编译周",
    toolVersionLabel: "媒体工具版本",
    mockBlankValue: "—",
    viewLicense: "查看 GPLv3 许可证全文",
    thirdPartyTitle: "前端主要依赖与字体声明",
    copyDiagnostics: "复制诊断信息",
  },
  devSim: {
    title: "模拟调试栏",
    partialIndex: "部分索引模式",
    finishIndex: "完成索引",
    previewLatency: "预览延迟模拟",
    reopenSource: "重新打开示例",
    advanceTask: "推进一步",
    forceFail: "模拟失败",
    forceInterrupt: "模拟中断",
    noActiveTask: "无进行中的任务",
  },
  shortcutNames: {
    step_1: "1 帧档位",
    step_2: "2 帧档位",
    step_4: "4 帧档位",
    step_8: "8 帧档位",
    step_12: "12 帧档位",
    step_24: "24 帧档位",
    step_30: "30 帧档位",
    step_prev: "向更早帧移动当前档位",
    step_next: "向更晚帧移动当前档位",
    play_pause: "播放 / 暂停",
    jump_first: "跳转到首帧",
    jump_last: "跳转到末帧",
    mark_in: "设为视频起点",
    mark_out: "设为视频终点",
    jump_dialog: "输入时间或帧号跳转",
    preflight: "发起导出预检",
    open_file: "打开视频",
    toggle_fullscreen: "全屏切换",
  },
  formatNotice(notice: Notice): LocalizedNotice {
    const d = notice.details ?? {};
    switch (notice.code) {
      case "index_seek_unconfirmed":
        return { title: "定位未完成", description: "在已扫描范围内无法确认目标帧。" };
      case "invalid_time":
        return { title: "时间格式无效", description: "请输入十进制秒数（如 0.250）或 HH:MM:SS.fraction。" };
      case "invalid_target":
        return { title: "目标格式无效", description: "请输入有效的正整数帧号或时间格式。" };
      case "frame_out_of_range":
        return { title: "帧号超出范围", description: "请求的帧号不存在于当前视频流中。" };
      case "time_out_of_range":
        return { title: "时间超出范围", description: "请求的时间点不在视频有效播放区间内。" };
      case "index_incomplete":
        return {
          title: "索引尚未完成",
          description: `当前已索引至第 ${String(d.indexed_through ?? "?")} 帧，请稍候。`,
        };
      case "range_reversed":
        return { title: "起止范围无效", description: "结束位置不能早于起始位置。" };
      case "targets_required":
        return { title: "请填写目标帧", description: "请至少输入一个有效的帧号或时间点。" };
      case "source_changed":
        return { title: "媒体已重新加载", description: "当前源已更新，请重新执行预检。" };
      case "video_stream_required":
        return { title: "请选择视频流", description: "当前所选流不是时序视频流。" };
      case "task_not_found":
        return { title: "任务不存在", description: "未找到指定的导出任务。" };
      case "source_unavailable":
        return { title: "无法打开文件", description: `模拟模式仅内置示例文件，无法打开：${String(d.path ?? "")}` };
      case "directory_unavailable":
        return { title: "无法访问目录", description: `无法读取目录内容：${String(d.directory ?? "")}` };
      case "invalid_index_page":
        return { title: "索引参数无效", description: "请求的帧索引范围无效。" };
      case "plan_stale":
        return { title: "预检结果已过期", description: "请重新执行预检以更新导出方案。" };
      case "plan_blocked":
        return { title: "暂无法导出", description: "请先调整上方不兼容的选项。" };
      case "confirmation_required":
        return { title: "请先确认变化", description: "勾选上方确认项后即可开始导出。" };
      case "commit_in_progress":
        return { title: "正在写入文件", description: "任务正在写入最终输出，暂不支持取消。" };
      case "retry_unavailable":
        return { title: "当前不可重试", description: "仅失败、已取消或中断的任务可重试。" };
      case "settings_stale":
        return { title: "设置已同步", description: "已刷新最新设置。" };
      case "fixture_export_failed":
        return { title: "模拟导出失败", description: "已按模拟调试指令触发失败状态。" };
      case "duplicates_removed":
        return {
          title: "已自动去除重复帧",
          description: `共输入 ${String(d.requested ?? "?")} 个目标，去重后导出 ${String(d.retained ?? "?")} 帧。`,
        };
      case "pixel_conversion":
        return {
          title: "像素格式转换",
          description: `将转换为 ${String(d.to ?? "?")}（源格式 ${String(d.from ?? "?")}）。`,
        };
      case "format_unsupported":
        return {
          title: "当前组合暂不支持",
          description: `模拟模式下暂不支持 ${String(d.mode ?? "?")} + ${String(d.format ?? "?")}（支持 RAW 与 PNG）。`,
        };
      case "range_changed":
        return {
          title: "起点已调整以保持流复制",
          description: `将从第 ${String(d.actual_first ?? "?")} 帧开始（原请求第 ${String(d.requested_first ?? "?")} 帧）。`,
        };
      case "will_reencode":
        return {
          title: "将重编码",
          description: `视频流 #${String(d.stream_index ?? "?")} 将按无损模式重新编码以精确匹配起止帧。`,
        };
      case "stream_excluded":
        return {
          title: "将排除媒体流",
          description: `流 #${String(d.stream_index ?? "?")} 不会写入输出文件。`,
        };
      case "stream_incompatible":
        return {
          title: "流与目标容器不兼容",
          description: `流 #${String(d.stream_index ?? "?")} 无法封装到 ${String(d.container ?? "?")}，可选择独立导出字幕、排除或更换容器。`,
        };
      case "output_directory_required":
        return { title: "请选择输出目录", description: "设置输出目录后即可执行预检。" };
      case "frame_format_changed":
        return {
          title: "画面格式发生变化",
          description: "目标帧之前的分辨率或像素格式发生变化，暂无法直接生成该帧预览。",
        };
      case "raw_layout_unsupported":
        return {
          title: "暂不支持该原始像素布局",
          description: "静帧导出支持 yuv420p 和 yuv420p10le。请选择采用其中一种像素格式的视频流。",
        };
      case "preview_cancelled":
        return { title: "预览请求已取消", description: "已切换至新的目标帧。" };
      case "rpc_timeout":
        return { title: "后端响应超时", description: "媒体服务未在预期时间内响应，请重试。" };
      case "host_unavailable":
        return { title: "媒体服务已停止", description: "请重新启动 Frame Clipper。" };
      case "still_checking":
        return { title: "正在检查导出条件", description: "正在核对所选帧和输出格式。" };
      case "still_frame_number_pending":
        return { title: "还需确认全片帧号", description: "先为当前视频建立完整索引，再重新预检。" };
      case "hdr_png_unavailable":
        return { title: "此 HDR 信号无法导出为 PNG", description: "16 位 HDR PNG 需要已验证的 10 位有限范围 BT.2020/PQ 基本层。" };
      case "hdr_png_metadata_unconfirmed":
        return { title: "无法核实 HDR 标记", description: "选中帧的色彩信号或静态 HDR 元数据无法核实。请选择另一帧重新预检。" };
      case "still_hdr_png_base_layer":
        return { title: "确认导出 16 位 HDR PNG", description: "BT.2020/PQ 基本层会转换为全幅 16 位 RGB，并保留支持的 HDR 静态色彩信息；图像不内嵌 Dolby Vision RPU，也不执行 Dolby Vision 渲染。" };
      case "dovi_rpu_unconfirmed":
        return { title: "无法匹配 Dolby Vision RPU", description: "导出要求在选中帧的 PTS 处确认唯一的 HEVC 访问单元。请检查源封装和时间戳，或选择其他帧。" };
      case "still_dovi_sidecar":
        return { title: "另存原始 Dolby Vision RPU", description: "PNG 与 RAW 不内嵌 RPU；帧内存在 RPU 时，会另存为同名 .rpu 与 .json 文件（记录源 Profile、时间戳与 SHA-256），不包含增强层视频或 Dolby Vision 播放。" };
      case "still_format_unavailable":
        return { title: "此格式尚未开放", description: "可用组合为原生 RAW 和符合条件的 SDR PNG、PPM、PAM。" };
      case "still_sdr_only":
        return { title: "此格式仅支持 SDR", description: "PPM 与 PAM 仅支持 SDR 帧。请查看此来源可用的其他格式。" };
      case "still_rgb_conversion":
        return { title: "确认转换为 RGB", description: "保留原始尺寸。YUV 会重采样为 RGB。8 位源使用每通道 8 位，10 位源使用每通道 16 位。输出像素会与转换后的像素独立核对。" };
      case "still_pnm_metadata_limits":
        return { title: "确认 PPM 或 PAM 元数据范围", description: "文件保留 RGB 像素和位深。色彩标记、旋转、像素宽高比和视频专用元数据将省略。" };
      case "still_png_metadata_limits":
        return { title: "确认 PNG 元数据范围", description: "旋转、交错扫描和视频专用元数据可能无法写入。当前导出不会旋转或去隔行。" };
      case "still_raw_metadata_limits":
        return { title: "确认 RAW 元数据范围", description: "RAW 保留原生样本。伴随 JSON 记录可读取的色彩、HDR 静态和源帧信息。可用的 Dolby Vision RPU 归档会单独列出。" };
      case "output_unavailable":
        return { title: "输出目录不可用", description: "选择现有的本地目录后重试。" };
      case "export_busy":
        return { title: "已有导出任务", description: "请等待该任务结束，或在任务队列中取消。" };
      case "export_interrupted":
        return { title: "导出已中断", description: "检查输出目录中的文件后重新预检。" };
      case "export_commit_uncertain":
        return { title: "需要检查输出文件", description: "无法确认部分文件是否已完整写入。请检查输出目录。" };
      case "still_verification_failed":
        return { title: "静帧校验失败", description: "文件解码结果与参考帧不一致。" };
      case "output_sequence_invalid":
        return { title: "导出编号需要恢复", description: "编号状态不可用。请保留现有输出并检查应用数据。" };
      case "export_target_limit":
        return { title: "本次最多可导出 500 帧", description: "请将较长的导出任务分批。" };
      case "clip_profile_unsupported":
        return { title: "此视频无法原码截取", description: "原码截片仅支持含 HDR10 兼容基本层的 Dolby Vision Profile 8.1 HEVC MP4（可保留逐帧 RPU），不支持 Profile 7 或其他格式的静默转换。" };
      case "clip_mode_unsupported":
        return { title: "此截片模式暂不可用", description: "请将视频原码复制到 MP4。" };
      case "clip_video_only":
        return { title: "请选择截片轨道", description: "可保留参考视频和最多一条 AAC 音轨，其他轨道请选择「排除」。" };
      case "clip_audio_single_track":
        return { title: "最多可保留一条 AAC 音轨", description: "请选择一条音轨，并排除其他音轨。" };
      case "clip_audio_codec_unsupported":
        return { title: "此音轨无法原码复制", description: "请选择 48 kHz 单声道或立体声 AAC-LC 音轨，或排除此轨。" };
      case "clip_audio_boundary_unsafe":
        return { title: "截取范围与 AAC 包边界未对齐", description: "请选择首尾均对齐完整音频包的范围，或排除该音轨。" };
      case "clip_audio_edit_unsupported":
        return { title: "无法保留此 AAC 音轨的时间编辑", description: "请避开编码延迟和尾部填充影响的范围，或排除该音轨。" };
      case "clip_audio_history_mismatch":
        return { title: "截取会改变解码后的音频", description: "该切点的 AAC 解码需要前面的样本。请另选范围或排除该音轨。" };
      case "clip_audio_verification_failed":
        return { title: "AAC 音轨校验失败", description: "暂存音频的压缩包、时间戳或解码样本与源不符。可查看任务日志。" };
      case "clip_full_index_required":
        return { title: "请先建立完整索引", description: "截片预检需要完整索引来确认起止帧。" };
      case "clip_boundary_unsafe":
        return { title: "此范围无法安全原码截取", description: "请从 IDR 帧开始，在下一个 IDR 的前一帧或视频末帧结束。导出包含所选首尾帧。" };
      case "clip_range_limit":
        return { title: "截取范围过长", description: "请选择最多 60 秒且不超过 2,048 帧的范围。" };
      case "clip_excluded_tracks":
        return { title: "省略标记为排除的轨道", description: "MP4 文件只包含计划中标记为原码复制的轨道。" };
      case "clip_excluded_chapters":
        return { title: "省略源章节", description: "导出的 MP4 将省略章节信息。" };
      case "clip_verification_failed":
        return { title: "片段校验失败", description: "暂存片段的码流、时间戳、色彩或解码帧与源不符。可查看任务日志或另选范围。" };
      case "export_unavailable":
        return { title: "导出暂不可用", description: "此开发版本支持打开媒体、逐帧定位和预览。" };
      case "directory_too_large":
        return { title: "目录中的项目过多", description: "请选择较小的目录，或输入媒体文件的完整路径。" };
      case "output_name_too_long":
        return { title: "源文件名过长", description: "源文件名加上导出后缀后超出路径长度限制，请重命名或缩短源文件名。" };
      case "output_conflicts":
        return { title: "输出文件名冲突过多", description: "目标目录中已有过多同名导出文件，请清理目录或更换输出目录。" };
      case "output_sequence_busy":
        return { title: "导出序号正被占用", description: "另一个导出任务正在分配输出序号，请稍候重试。" };
      case "raw_dimensions_unknown":
        return { title: "无法确认源帧尺寸", description: "当前帧缺少有效的分辨率信息，无法导出原生 RAW。" };
      case "raw_size_limit":
        return { title: "帧尺寸超出 RAW 解码上限", description: "当前帧像素数量超出 RAW 导出限制。" };
      case "raw_verification_failed":
        return { title: "RAW 像素校验失败", description: "导出的原生像素数据与布局或参考帧不一致。" };
      case "still_metadata_unavailable":
        return { title: "无法获取静帧元数据", description: "目标帧缺少有效 PTS 或超出探测范围，无法确认对应帧元数据。" };
      case "still_output_invalid":
        return { title: "静帧输出格式无效", description: "生成的图像文件头或像素数据长度不符合预期。" };
      case "task_retry_unavailable":
        return { title: "当前不可重试", description: "仅失败、已取消或中断的任务可重新预检并重试。" };
      case "media_decode_reported_error":
        return { title: "媒体解码报告错误", description: "解码器在读取目标帧时报告错误，请检查源文件或改选附近帧。" };
      case "frame_index_limit":
        return { title: "已达到 500,000 帧索引上限", description: "当前索引最多支持 500,000 帧，超出部分暂不纳入完整索引。" };
      case "host_busy":
        return { title: "媒体服务正忙", description: "媒体服务正在处理其他请求，请稍候重试。" };
      case "file_required":
        return { title: "请选择媒体文件", description: "目标路径不是有效的本地媒体文件。" };
      case "local_path_required":
        return { title: "请使用本地路径", description: "请选择本地磁盘上的文件或目录。" };
      case "no_decoded_frames":
        return { title: "未解码到有效帧", description: "所选流或时间区间未能解码出任何视频帧。" };
      case "pixel_format_unknown":
        return { title: "像素格式未知", description: "当前视频帧未提供可识别的像素格式。" };
      case "stream_index_invalid":
        return { title: "流索引无效", description: "所选媒体流不存在于当前文件中。" };
      case "invalid_request":
        return { title: "请求参数无效", description: "导出或预览参数不完整或格式有误。" };
      case "settings_conflict":
        return { title: "设置版本冲突", description: "设置已被其他操作更新，请刷新后重试。" };
      case "settings_invalid":
        return { title: "设置参数无效", description: "部分设置值不符合要求，未能保存。" };
      case "frame_duration_unresolved":
        return { title: "帧时长未确认", description: "当前帧缺少可核对的持续时间。" };
      case "frame_stream_mismatch":
        return { title: "帧与所选流不匹配", description: "索引或预览结果不属于当前活动视频流。" };
      case "frame_hash_invalid":
        return { title: "帧哈希校验无效", description: "解码帧的校验摘要格式无效。" };
      case "timeline_gap":
        return { title: "时间线存在跳变", description: "相邻帧时间戳存在异常间隔，无法按连续时间确认。" };
      case "timeline_inferred":
        return { title: "时间戳为推断值", description: "源流缺少可靠 PTS，当前边界无法按精确时间戳核验。" };
      case "timeline_unresolved":
        return { title: "时间线未确认", description: "尚无法确认目标帧在时间线上的精确位置。" };
      case "timestamp_ambiguous":
        return { title: "时间戳存在歧义", description: "多个帧匹配同一时间戳，无法确定唯一帧。" };
      case "tool_failed":
        return { title: "媒体工具执行失败", description: "底层媒体工具返回异常状态，请查看任务日志。" };
      case "tool_timeout":
        return { title: "媒体工具执行超时", description: "媒体工具未在规定时间内完成，请重试或缩小范围。" };
      case "tool_output_limit":
        return { title: "媒体工具输出超出上限", description: "媒体工具返回的数据量超出限制。" };
      case "tool_output_invalid":
        return { title: "媒体工具输出无效", description: "无法解析媒体工具返回的数据。" };
      case "tool_version_mismatch":
        return { title: "媒体工具版本不匹配", description: "捆绑的媒体工具版本与预期不符。" };
      case "tool_checksum_mismatch":
        return { title: "媒体工具校验和不匹配", description: "捆绑媒体工具的完整性校验未通过。" };
      case "tool_start_failed":
        return { title: "无法启动媒体工具", description: "媒体工具进程未能启动，请检查安装目录完整性。" };
      case "cancelled":
        return { title: "操作已取消", description: "当前请求已取消。" };
      default:
        return { title: notice.code, description: JSON.stringify(d) };
    }
  },
};
