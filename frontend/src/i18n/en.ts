// SPDX-License-Identifier: GPL-3.0-or-later

import type { Notice } from "../core/contract.ts";
import type { Dictionary } from "./zh-CN.ts";

export const en: Dictionary = {
  appName: "Frame Clipper",
  appTagline: "Frame-accurate still extraction & lossless clip cutting",
  simulatedBadge: "Simulated Data",
  simulatedBanner: "Using simulated data. Previews and exports do not touch local files.",
  openMedia: "Open Media",
  mediaOpen: {
    probing: "Reading video information",
    indexing: "Indexing video frames",
    preview: "Preparing the first frame",
    seeking: "Locating frame",
    noVideo: "This file has no video stream to preview.",
    frameLimit: (frames) => `Indexed the first ${frames.toLocaleString("en")} frames. Later frames cannot be selected yet.`,
    indexed: (frames) => `${frames.toLocaleString("en")} frames read`,
    percent: (value) => `About ${value}%`,
    exportPending: "You can preview and locate video frames. Still-image and video file export are in development.",
    hostMissing: "Start Frame Clipper from FrameClipper.exe.",
  },
  indexOptions: {
    mode: "Indexing mode",
    onDemand: "On demand",
    full: "Full index",
    modeHelp: "On-demand indexing reads frames near the selected time. Full indexing scans the active video stream in the background.",
    pendingOrdinal: "Absolute frame number pending",
    confirmedTime: "Preview frame with a verified timestamp",
    timeline: "Seek by time",
    seekFailed: "The target frame could not be verified in the scanned interval.",
    expand: "Scan a wider interval",
    buildFull: "Build a full index for this video",
    cacheTitle: "Index cache",
    cacheUsage: (used, limit) => `${used} MiB used, ${limit} MiB limit`,
    clearCache: "Clear index cache",
    cacheError: "The index cache could not be read or cleared.",
    settingsError: "Settings could not be saved.",
  },
  settings: "Settings",
  about: "About",
  language: "Language",
  devSimToggle: "Sim Controls",
  unknown: "Unknown",
  none: "None",
  close: "Close",
  cancel: "Cancel",
  confirm: "Confirm",
  save: "Save",
  apply: "Apply",
  reset: "Reset Defaults",
  copy: "Copy",
  copied: "Copied",
  browse: "Browse",
  retry: "Retry",
  details: "Details",
  emptyStateTitle: "Inspect a video frame by frame",
  emptyStateHint: "Select a frame or mark a range, then check the export before saving.",
  workspace: {
    preview: "Preview",
    export: "Export",
    timecode: "Timecode",
    advanced: "More options",
    editExport: "Export settings",
    chooseFolder: "Choose a folder",
    sectionTarget: "Target & Range",
    sectionFormat: "Format & Media",
    sectionDestination: "Destination",
    inspectorSettings: "Settings",
    inspectorPlan: "Preflight",
    inspectorTasks: "Tasks",
    timelineLabel: "Timeline",
  },
  panelResize: "Resize the preview pane",
  dropNotFixture: "Simulated mode only includes C:\\FrameClipperFixtures\\Theater.mkv.",
  panelPreviewTitle: "Preview & timeline",
  panelExportTitle: "Extraction & Export",
  toasts: {
    markedIn: (frame) => `In point set to frame #${frame}`,
    markedOut: (frame) => `Out point set to frame #${frame}`,
    settingsSaved: "Settings saved",
    taskStarted: (taskId) => `Queued export task ${taskId}`,
    taskCancelled: (taskId) => `Cancelled task ${taskId}`,
    copied: "Copied to clipboard",
    streamSwitched: (index) => `Active video stream switched to #${index}`,
    indexCompleted: "Frame indexing complete",
    grabbedFrame: (label) => `Still target set to ${label}`,
  },
  mediaSummary: {
    container: "Container",
    size: "Size",
    duration: "Duration",
    videoStreams: "Timed Video",
    audioStreams: "Audio",
    subtitleStreams: "Subtitles",
    coversAndAttachments: "Covers / Attach",
    chapters: "Chapters",
    activeVideoStream: "Active Video Stream",
    technicalDetails: "Tech Details",
    hideDetails: "Hide Details",
    streamSummaryCompact: (v, a, s, c) => `${v}V / ${a}A / ${s}S / ${c}C`,
    streamIndex: "Stream",
    kind: "Kind",
    codec: "Codec",
    resolution: "Resolution",
    pixelFormat: "Pixel Format",
    timeBase: "Time Base",
    language: "Language",
    title: "Title",
    colorspace: "Colorspace",
    hdrMetadata: "HDR Metadata",
    sarDar: "SAR / DAR",
    rotation: "Rotation",
    sampleRate: "Sample Rate",
    channels: "Channels",
    sha256: "SHA-256",
    toolVersion: "Probe Tool",
  },
  streamKinds: {
    video: "Timed Video",
    audio: "Audio",
    subtitle: "Subtitle",
    attached_picture: "Attached Cover",
    attachment: "Attachment",
    data: "Data",
    unknown: "Unknown",
  },
  streamKindShort: {
    video: "V",
    audio: "A",
    subtitle: "S",
    attached_picture: "C",
    attachment: "T",
    data: "D",
    unknown: "?",
  },
  preview: {
    fitMode: "Fit",
    originalMode: "100%",
    recenter: "Recenter",
    panHint: "100% Original Pixels, drag or nudge to pan",
    panLeft: "Pan left",
    panUp: "Pan up",
    panDown: "Pan down",
    panRight: "Pan right",
    audioTrack: "Preview Audio",
    subtitlesToggle: "Subtitles",
    subtitlesNeverBurned: "Preview only (not in export)",
    accuracyConfirmed: "Confirmed",
    accuracyPending: "Pending",
    copyFrame: "Copy",
    fullscreen: "Fullscreen",
    exitFullscreen: "Exit Fullscreen",
    previewOnlyNotice: "Preview display settings do not affect exports",
  },
  transport: {
    firstFrame: "First",
    prevStep: "Step Back",
    play: "Play",
    pause: "Pause",
    nextStep: "Step Forward",
    lastFrame: "Last",
    markIn: "In",
    markOut: "Out",
    jumpTo: "Jump",
    grabCurrentFrame: "Grab Frame",
    precisionMs: "ms",
    precisionUs: "μs",
    frameCounter: "Frame",
    unknownTotal: "Unknown",
    indexedThrough: "indexed through",
    indexPartialBadge: "Partial Index",
    indexCompleteBadge: "Index Complete",
    stepGearLabel: "Step Gear",
    stepGearFrames: "f",
    ptsLabel: "PTS",
  },
  timeline: {
    title: "Frame Timeline",
    frameLabel: (number) => `Frame ${number}`,
    zoomOut: "Zoom Out",
    zoomIn: "Zoom In",
    zoomReset: "Reset",
    keyframeHint: "Keyframe candidate",
    unindexedRegion: "Unindexed region",
    inMarker: "IN",
    outMarker: "OUT",
    empty: "Open media to inspect the frame timeline",
    pagePrev: "Prev",
    pageNext: "Next",
    pageRange: (first, last) => `Frames ${first}-${last}`,
  },
  exportPanel: {
    modeStill: "Still Image",
    modeClip: "Video Clip",
    targetMode: "Target Mode",
    targetSingle: "Single",
    targetBatch: "Batch List",
    targetInterval: "Fixed Interval",
    addressKindLabel: "Input Mode",
    addressKindFrame: "Frame",
    addressKindTime: "Time",
    useCurrentFrame: "Current",
    targetInputLabel: "Target",
    batchHint: "Enter frame numbers (e.g. 1, f:3) or times (e.g. 0.250, 00:00:00.250) per line or comma",
    intervalStart: "Start",
    intervalEnd: "End",
    intervalStep: "Step",
    stillMode: "Still Mode",
    losslessImageMode: "Lossless Image",
    nativePixelsMode: "Native Pixels",
    stillFormat: "Format",
    stillFormatPngHdrLabel: "PNG (16-bit HDR)",
    stillFormatDescPngSdr: "Lossless RGB image at original dimensions",
    stillFormatDescPngHdr: "16-bit RGB; preserves supported static HDR color info, no embedded RPU",
    stillFormatDescPngHdrUnsupported: "Requires a confirmed 10-bit BT.2020/PQ base layer",
    stillFormatDescSdrOnly: "SDR only",
    stillFormatDescRaw: "Keeps native decoded pixel samples with companion JSON metadata",
    stillFormatDescRawRpu: "Keeps native pixels and JSON; verified RPU archived as .rpu",
    stillFormatUnavailableTitle: "Selected still format is unavailable for this source",
    switchToRaw: "Switch to Native RAW",
    switchToHdrPng: "Switch to 16-bit HDR PNG",
    switchToStill: "Switch to Still Image",
    hdrPngHint: "16-bit HDR PNG preserves supported static HDR color info (BT.2020/PQ, cICP / mDCV / cLLI), does not embed Dolby Vision RPU, and does not apply Dolby Vision rendering.",
    rpuHint: "Neither PNG nor RAW embeds Dolby Vision RPU. Verified RPU for the selected frame is saved separately as matching .rpu and .json files.",
    allowDuplicates: "Keep duplicate mapped frames",
    allowDuplicatesHint: "Deduplicates by default while preserving first-seen order",
    clipStart: "Start",
    clipEnd: "End",
    clipMode: "Clip Mode",
    streamCopyMode: "Stream Copy (Default)",
    frameAccurateMode: "Frame Accurate",
    container: "Container",
    videoEncoder: "Video Encoder",
    encoderAuto: "Auto (Match Source)",
    streamSelection: "Stream Selection",
    referenceStreamLocked: "Active reference",
    clipDolbyHint: "Stream copy supports Dolby Vision Profile 8.1 HEVC MP4 with an HDR10-compatible base layer without re-encoding, and preserves frame-by-frame RPU in the bitstream.",
    clipProfile81ReadyBadge: "Ready for preflight",
    clipProfile81ReadyTitle: "Dolby Vision Profile 8.1 stream copy",
    clipProfile7Badge: "Profile 7 unsupported",
    clipProfile7Title: "Dolby Vision Profile 7 clip export is unsupported",
    clipProfile7Hint: "Dolby Vision Profile 7 clip export is unavailable. Switch to Still Image to see the formats available for this source.",
    clipUnavailableBadge: "Clip copy unavailable",
    clipContainerUnsupportedTitle: "Container unsupported for stream copy",
    clipContainerUnsupportedHint: "This stream is Dolby Vision Profile 8.1, but stream copy currently requires an MP4 container (not QuickTime) and will not silently remux or re-encode.",
    clipSourceUnsupportedTitle: "This source cannot be stream-copied as a clip",
    clipSourceUnsupportedHint: "Stream copy currently supports only Dolby Vision Profile 8.1 HEVC MP4 with an HDR10-compatible base layer (preserving frame-by-frame RPU). Other sources are not silently converted; use Still Image instead.",
    clipNeedsFullIndexTitle: "Full index required before clip export",
    clipNeedsFullIndexHint: "Build the full index for this video to verify both clip boundaries.",
    clipIndexLimitHint: "This video reached the 500,000-frame index limit, so a full index is unavailable for clip export.",
    clipAudioUnsupportedHint: "Requires 48 kHz AAC-LC in MP4 with a 1/48000 time base and a mono or stereo layout.",
    clipAudioMultipleHint: "Retain at most one AAC audio track and exclude the others.",
    clipScope: "Start on an IDR frame and end just before the next IDR or on the final frame. Retain one 48 kHz AAC-LC track if both boundaries align.",
    streamRetain: "Retain",
    streamExclude: "Exclude",
    streamSeparate: "Export Separately",
    outputDirectory: "Output Directory",
    noDefaultOutputDir: "No fixed default output directory set",
    setDefaultDir: "Set as Default",
    validationLevel: "Validation",
    validationDefault: "Default",
    validationDeep: "Deep",
    runPreflight: "Run Preflight",
    preflightStale: "Options changed. Run preflight to update the plan.",
    mappedFrameHint: (frame, time) => `Maps to frame #${frame} (${time})`,
    inclusiveCountHint: (first, last, count) => `Range: #${first} → #${last}, ${count} frames (inclusive)`,
  },
  stillFormats: {
    png: "PNG (Default)",
    bmp: "BMP",
    tiff: "TIFF",
    jxl: "JPEG XL",
    webp: "WebP (Lossless)",
    ppm: "PPM",
    pam: "PAM",
    exr: "OpenEXR",
    raw: "RAW (Raw Pixels + JSON)",
  },
  planCard: {
    title: "Export Plan & Preflight",
    empty: "Adjust options and run preflight to preview the export plan.",
    statusReady: "Ready",
    statusUsed: "Used",
    statusNeedsConfirmation: "Needs Confirmation",
    statusBlocked: "Blocked",
    requestedRange: "Requested Range",
    actualRange: "Actual Feasible Range",
    exclusiveEnd: "(end exclusive)",
    rangeEvidenceEstimated: "Estimated (verified on run)",
    rangeEvidenceVerified: "Verified",
    framesCount: "frames",
    remuxNoReencode: "Remux / Stream copy only — no re-encoding",
    remuxPreservesRpu: "Stream copy without re-encoding — preserves frame-by-frame Dolby Vision RPU",
    willReencodeBanner: "Will re-encode",
    streamPlan: "Per-Stream Plan",
    aacCopy: (index: number, packets: number, rate: number, channels: number) =>
      `Track #${index} uses ${packets} complete AAC packets at ${rate / 1000} kHz (${channels === 1 ? "mono" : "stereo"}).`,
    warnings: "Notes & Limits",
    confirmationsTitle: "Review changes",
    confirmationsHint: "Confirm the changes below before exporting:",
    filenamePreview: "Output Filename Preview",
    sequenceNote: "{sequence} is filled with the next export number when saved",
    expectedOutputs: "Expected Primary Outputs",
    startExport: "Start Export",
    confirmRemaining: (count) => `${count} item(s) to confirm`,
    staleReason: "Options changed — run preflight again",
    usedReason: "Run preflight for another export.",
    blockedReason: "Adjust incompatible options above",
  },
  streamActions: {
    copy: "Stream Copy",
    native_pixels: "Native pixel samples",
    remux: "Remux (No Re-encode)",
    lossless_encode: "Lossless Re-encode",
    lossy_encode: "Lossy Re-encode",
    retime: "Retime",
    separate: "Separate Export",
    exclude: "Exclude",
    unsupported: "Unsupported",
  },
  tasks: {
    title: "Task Queue",
    empty: "No export tasks yet",
    clipVerification: {
      video_packets: "Checking video packets",
      video_reference: "Decoding source reference frames",
      video_frames: "Comparing video frames",
      audio: "Verifying audio",
    },
    verifiedFrames: (completed, total) => `${completed} / ${total} frames verified`,
    speed: "Speed",
    eta: "ETA",
    cancelTask: "Cancel",
    commitLocked: "Writing output...",
    retryTask: "Re-preflight & Retry",
    viewLog: "Log & Result",
    simulatedNotice: "Simulated export complete",
    writtenFiles: "Files written",
    outputPaths: "Output Paths",
    globalNumbers: "Global Numbers",
    validationLabel: "Validation",
    validationSimulated: "Simulated",
    clipResult: (first: number, last: number, count: number) =>
      `Frames #${first}–#${last} (${count}) verified without re-encoding`,
    aacVerified: (count: number) => `${count} AAC packets and decoded audio verified`,
    copyLog: "Copy Diagnostic Log",
  },
  taskPhases: {
    queued: "Queued",
    preflight: "Preflight",
    awaiting_confirmation: "Awaiting Confirmation",
    running: "Exporting",
    verifying: "Verifying",
    committing: "Writing files",
    succeeded: "Completed",
    failed: "Failed",
    cancelled: "Cancelled",
    interrupted: "Interrupted",
  },
  pathPicker: {
    openFileTitle: "Open Media File",
    selectDirTitle: "Select Output Directory",
    currentPath: "Current Path",
    goUp: "Up",
    go: "Go",
    emptyDir: "Directory is empty",
    openSelectedFile: "Open File",
    selectCurrentDir: "Select This Directory",
    directoryType: "Folder",
    fileType: "Media",
    keyboardHint: "↑/↓ Select | Enter Open/Enter | Backspace Parent",
  },
  jumpDialog: {
    title: "Jump to Frame or Time",
    modeFrame: "Frame Number (1-based)",
    modeTime: "Relative Time (sec or HH:MM:SS.mmm)",
    inputLabel: "Target",
    placeholderFrame: "e.g. 3",
    placeholderTime: "e.g. 0.250 or 00:00:00.250",
    jumpAction: "Jump",
  },
  clipboardDialog: {
    title: "Copy Current Frame to Clipboard",
    body: "Copy the current frame to the clipboard as a bitmap.",
    conversionNote: "Clipboard copies convert to RGB bitmap (not raw source pixels) without creating a file or using an export number.",
    noSequenceNote: "",
    confirmCopy: "Copy Frame",
  },
  settingsDialog: {
    title: "Settings",
    tabGeneral: "General & Paths",
    tabShortcuts: "Shortcuts",
    tabStorage: "Storage & Cache",
    localeLabel: "Interface Language",
    precisionLabel: "Time Display Precision",
    defaultOutputDir: "Fixed Default Output Directory",
    defaultValidation: "Default Validation Level",
    shortcutAction: "Action",
    shortcutKey: "Binding",
    shortcutPressKey: "Press key combo…",
    shortcutConflict: "Shortcut conflict detected",
    resetShortcuts: "Reset All Defaults",
    storageSimBanner: "In simulated mode, cleanup applies to the current session only.",
    storageRootTitle: "Application Data Folders",
    storageBuckets: {
      cache: "Frame index & preview cache",
      logs: "Old logs",
      temp: "Temporary files",
      protectedData: "Settings & export counter (kept on cleanup)",
    },
    clearCacheBtn: "Clear Cache",
    clearCacheDone: "Cache cleared. Settings and export counter were kept.",
  },
  aboutDialog: {
    copyFailed: "The clipboard could not be written.",
    title: "About Frame Clipper",
    purpose: "Open-source desktop utility for frame-accurate still extraction and lossless video clip cutting.",
    developerLabel: "Developer",
    licenseLabel: "License",
    versionLabel: "Version",
    compileWeekLabel: "Compile ISO Week",
    toolVersionLabel: "Media Tooling",
    mockBlankValue: "—",
    viewLicense: "View Full GPLv3 License",
    thirdPartyTitle: "Frontend Dependencies & Fonts",
    copyDiagnostics: "Copy Diagnostics",
  },
  devSim: {
    title: "Simulation Controls",
    partialIndex: "Partial Index Mode",
    finishIndex: "Finish Index",
    previewLatency: "Simulated Preview Latency",
    reopenSource: "Reopen Sample",
    advanceTask: "Advance Step",
    forceFail: "Force Failed",
    forceInterrupt: "Force Interrupted",
    noActiveTask: "No active task",
  },
  shortcutNames: {
    step_1: "1 Frame Gear",
    step_2: "2 Frames Gear",
    step_4: "4 Frames Gear",
    step_8: "8 Frames Gear",
    step_12: "12 Frames Gear",
    step_24: "24 Frames Gear",
    step_30: "30 Frames Gear",
    step_prev: "Step Earlier by Gear",
    step_next: "Step Later by Gear",
    play_pause: "Play / Pause",
    jump_first: "Jump to First Frame",
    jump_last: "Jump to Last Frame",
    mark_in: "Set Clip In Point",
    mark_out: "Set Clip Out Point",
    jump_dialog: "Jump to Time or Frame",
    preflight: "Run Export Preflight",
    open_file: "Open Media",
    toggle_fullscreen: "Toggle Fullscreen",
  },
  formatNotice(notice: Notice) {
    const d = notice.details ?? {};
    switch (notice.code) {
      case "index_seek_unconfirmed":
        return { title: "Seek incomplete", description: "The scanned interval did not confirm the target frame." };
      case "invalid_time":
        return { title: "Invalid time format", description: "Enter decimal seconds (e.g. 0.250) or HH:MM:SS.fraction." };
      case "invalid_target":
        return { title: "Invalid target", description: "Enter a positive integer frame number or valid time." };
      case "frame_out_of_range":
        return { title: "Frame out of range", description: "The requested frame does not exist in this video stream." };
      case "time_out_of_range":
        return { title: "Time out of range", description: "The requested time falls outside the stream playback span." };
      case "index_incomplete":
        return {
          title: "Indexing in progress",
          description: `Indexed through frame ${String(d.indexed_through ?? "?")} so far. Please wait.`,
        };
      case "range_reversed":
        return { title: "Invalid range", description: "End target cannot precede start target." };
      case "targets_required":
        return { title: "Enter a target", description: "Specify at least one valid frame number or timestamp." };
      case "source_changed":
        return { title: "Media reloaded", description: "Source changed. Run preflight again to update the plan." };
      case "video_stream_required":
        return { title: "Select a video stream", description: "The selected stream is not a timed video stream." };
      case "task_not_found":
        return { title: "Task not found", description: "The requested export task could not be found." };
      case "source_unavailable":
        return { title: "Cannot open file", description: `Simulated mode only includes the built-in sample: ${String(d.path ?? "")}` };
      case "directory_unavailable":
        return { title: "Directory unavailable", description: `Cannot read directory: ${String(d.directory ?? "")}` };
      case "invalid_index_page":
        return { title: "Invalid index range", description: "Requested frame index bounds are invalid." };
      case "plan_stale":
        return { title: "Plan out of date", description: "Run preflight again to update the export plan." };
      case "plan_blocked":
        return { title: "Cannot export", description: "Adjust the incompatible options above first." };
      case "confirmation_required":
        return { title: "Review required", description: "Confirm the changes above before starting export." };
      case "commit_in_progress":
        return { title: "Writing output", description: "Task is writing final output and cannot be cancelled now." };
      case "retry_unavailable":
        return { title: "Retry unavailable", description: "Only failed, cancelled, or interrupted tasks can be retried." };
      case "settings_stale":
        return { title: "Settings synced", description: "Latest settings have been loaded." };
      case "fixture_export_failed":
        return { title: "Simulated export failed", description: "Triggered simulated failure from simulation controls." };
      case "duplicates_removed":
        return {
          title: "Duplicate targets removed",
          description: `Entered ${String(d.requested ?? "?")} targets; exporting ${String(d.retained ?? "?")} unique frames.`,
        };
      case "pixel_conversion":
        return {
          title: "Pixel format conversion",
          description: `Converts from ${String(d.from ?? "?")} to ${String(d.to ?? "?")}.`,
        };
      case "format_unsupported":
        return {
          title: "Combination unavailable",
          description: `Simulated mode does not support ${String(d.mode ?? "?")} + ${String(d.format ?? "?")} (supports RAW and PNG).`,
        };
      case "range_changed":
        return {
          title: "Start adjusted for stream copy",
          description: `Starts at frame ${String(d.actual_first ?? "?")} (requested frame ${String(d.requested_first ?? "?")}).`,
        };
      case "will_reencode":
        return {
          title: "Will re-encode",
          description: `Stream #${String(d.stream_index ?? "?")} will be losslessly re-encoded to match exact frame bounds.`,
        };
      case "stream_excluded":
        return {
          title: "Stream excluded",
          description: `Stream #${String(d.stream_index ?? "?")} will be omitted from the output file.`,
        };
      case "stream_incompatible":
        return {
          title: "Incompatible with container",
          description: `Stream #${String(d.stream_index ?? "?")} cannot be muxed into ${String(d.container ?? "?")}. Export subtitles separately, exclude, or switch container.`,
        };
      case "output_directory_required":
        return { title: "Choose an output folder", description: "Select an output folder before running preflight." };
      case "frame_format_changed":
        return {
          title: "Frame format changed",
          description: "Resolution or pixel format changed before the target frame; preview is unavailable for this frame.",
        };
      case "raw_layout_unsupported":
        return {
          title: "Raw pixel layout unsupported",
          description: "Still export supports yuv420p and yuv420p10le. Choose a video stream with one of these pixel formats.",
        };
      case "preview_cancelled":
        return { title: "Preview cancelled", description: "Switched to a newer target frame." };
      case "rpc_timeout":
        return { title: "Backend request timed out", description: "The media service did not respond in time. Please retry." };
      case "host_unavailable":
        return { title: "Media service stopped", description: "Restart Frame Clipper to continue." };
      case "still_checking":
        return { title: "Checking export", description: "Verifying the selected frames and output format." };
      case "still_frame_number_pending":
        return { title: "Frame number needs verification", description: "Build the full index for this video and run preflight again." };
      case "hdr_png_unavailable":
        return { title: "This HDR signal cannot be exported as PNG", description: "16-bit HDR PNG requires a verified limited-range 10-bit BT.2020/PQ base layer." };
      case "hdr_png_metadata_unconfirmed":
        return { title: "The HDR labels could not be verified", description: "The selected frame did not provide the expected color signal or valid static metadata. Choose another frame and run preflight again." };
      case "still_hdr_png_base_layer":
        return { title: "Confirm 16-bit HDR PNG", description: "The BT.2020/PQ base layer becomes full-range 16-bit RGB and retains supported static HDR color metadata. It does not embed Dolby Vision RPU or apply Dolby Vision rendering." };
      case "dovi_rpu_unconfirmed":
        return { title: "The Dolby Vision RPU could not be matched", description: "The export requires one confirmed HEVC access unit at the selected frame’s PTS. Check the source’s container and time stamps, or choose another frame." };
      case "still_dovi_sidecar":
        return { title: "Archive the original Dolby Vision RPU", description: "Neither PNG nor RAW embeds RPU. When the frame carries an RPU, its original NAL bytes are saved separately in a matching .rpu file and JSON records the source profile, time, and SHA-256. Enhancement-layer video and Dolby Vision playback are outside this still export." };
      case "still_format_unavailable":
        return { title: "Format unavailable", description: "Choose native RAW or a supported SDR PNG, PPM, or PAM combination." };
      case "still_sdr_only":
        return { title: "This format is limited to SDR", description: "PPM and PAM support SDR frames only. Check the available formats for this source." };
      case "still_rgb_conversion":
        return { title: "Confirm conversion to RGB", description: "Original dimensions are kept. YUV is resampled to RGB at 8 bits per channel for 8-bit sources or 16 for 10-bit sources. The output is verified against the converted pixels." };
      case "still_pnm_metadata_limits":
        return { title: "Confirm PPM or PAM metadata limits", description: "The file stores the RGB raster and its sample depth. Color tags, rotation, pixel aspect ratio and video-specific metadata are omitted." };
      case "still_png_metadata_limits":
        return { title: "Confirm PNG metadata limits", description: "Rotation, interlacing and video-specific metadata may be omitted. The exported pixels keep their original orientation and field layout." };
      case "still_raw_metadata_limits":
        return { title: "Confirm RAW metadata limits", description: "RAW keeps the native samples. Its JSON records available color, static HDR and frame information. Dolby Vision RPU archiving is listed separately when available." };
      case "output_unavailable":
        return { title: "Output directory unavailable", description: "Choose an existing local directory and try again." };
      case "export_busy":
        return { title: "An export is active", description: "Wait for it to finish or cancel it in the task queue." };
      case "export_interrupted":
        return { title: "Export interrupted", description: "Check the output directory before running preflight again." };
      case "export_commit_uncertain":
        return { title: "Check the output files", description: "The job could not verify that every file was fully committed." };
      case "still_verification_failed":
        return { title: "Still-frame verification failed", description: "The decoded output differs from the reference frame." };
      case "output_sequence_invalid":
        return { title: "Export numbering needs recovery", description: "Keep existing output and check the application data." };
      case "export_target_limit":
        return { title: "Up to 500 frames per export", description: "Split longer exports into smaller batches." };
      case "clip_profile_unsupported":
        return { title: "This video cannot be copied as a clip", description: "Stream copy supports only Dolby Vision Profile 8.1 HEVC MP4 with an HDR10-compatible base layer (preserving frame-by-frame RPU). Profile 7 and other formats are not silently converted." };
      case "clip_mode_unsupported":
        return { title: "This clip mode is unavailable", description: "Use stream copy to MP4 with the original video encoding." };
      case "clip_video_only":
        return { title: "Choose the clip tracks", description: "Keep the reference video and up to one AAC track. Exclude all other tracks." };
      case "clip_audio_single_track":
        return { title: "Only one AAC track can be retained", description: "Choose one audio track and exclude the others." };
      case "clip_audio_codec_unsupported":
        return { title: "This audio track cannot be copied", description: "Select a 48 kHz mono or stereo AAC-LC track, or choose Exclude." };
      case "clip_audio_boundary_unsafe":
        return { title: "The AAC packet boundaries do not align", description: "Choose a range that starts and ends on complete audio packets, or exclude the AAC track." };
      case "clip_audio_edit_unsupported":
        return { title: "The AAC timing edits cannot be preserved", description: "Choose a range clear of priming or end padding, or exclude this audio track." };
      case "clip_audio_history_mismatch":
        return { title: "The cut changes the decoded audio", description: "The AAC decoder needs earlier samples at this cut. Choose another range or exclude the audio track." };
      case "clip_audio_verification_failed":
        return { title: "AAC verification failed", description: "The staged audio does not match the source packets, timing, or decoded samples. Check the task log." };
      case "clip_full_index_required":
        return { title: "Build the full index first", description: "The index provides the actual frames at both clip boundaries." };
      case "clip_boundary_unsafe":
        return { title: "This range is unsafe for stream copy", description: "Start on an IDR frame and end just before the next IDR or on the final frame. Both selected frames are included." };
      case "clip_range_limit":
        return { title: "The range is too long", description: "Choose up to 60 seconds and 2,048 frames." };
      case "clip_excluded_tracks":
        return { title: "Omit the excluded tracks", description: "The MP4 will contain the tracks marked for copy." };
      case "clip_excluded_chapters":
        return { title: "Omit source chapters", description: "The exported MP4 will not contain chapters." };
      case "clip_verification_failed":
        return { title: "Clip verification failed", description: "The staged clip did not match the source packets, timing, color, or decoded frames. Check the task log or try another range." };
      case "export_unavailable":
        return { title: "Export unavailable", description: "This development build supports opening media, frame navigation, and preview." };
      case "directory_too_large":
        return { title: "Too many items in this folder", description: "Choose a smaller folder or enter the full path to a media file." };
      case "output_name_too_long":
        return { title: "Source filename is too long", description: "Adding the export suffix exceeds the path limit. Shorten the source filename and retry." };
      case "output_conflicts":
        return { title: "Too many output name conflicts", description: "Too many existing files in the target folder match this selection. Clean up or pick another folder." };
      case "output_sequence_busy":
        return { title: "Export numbering is busy", description: "Another export is reserving an output number. Please try again shortly." };
      case "raw_dimensions_unknown":
        return { title: "Frame dimensions unknown", description: "The selected frame has no confirmed dimensions for native RAW export." };
      case "raw_size_limit":
        return { title: "Frame exceeds RAW size limit", description: "The frame dimensions exceed the RAW decoder limit." };
      case "raw_verification_failed":
        return { title: "RAW verification failed", description: "The decoded RAW data differs from its layout or the reference frame." };
      case "still_metadata_unavailable":
        return { title: "Still metadata unavailable", description: "The frame has no source PTS or falls outside the metadata probe range." };
      case "still_output_invalid":
        return { title: "Invalid still output", description: "The generated image header or raster length did not match expectations." };
      case "task_retry_unavailable":
        return { title: "Retry unavailable", description: "Only failed, cancelled, or interrupted exports can be planned again." };
      case "media_decode_reported_error":
        return { title: "Media decoder reported an error", description: "The decoder reported errors while reading this frame. Check the source file or choose a nearby frame." };
      case "frame_index_limit":
        return { title: "500,000-frame index limit reached", description: "The index supports up to 500,000 frames; later frames are not included in the full index." };
      case "host_busy":
        return { title: "Media service is busy", description: "Another request is running in the media service. Please try again." };
      case "file_required":
        return { title: "Select a media file", description: "The selected path is not a valid local media file." };
      case "local_path_required":
        return { title: "Local path required", description: "Select a file or folder on a local drive." };
      case "no_decoded_frames":
        return { title: "No decoded frames", description: "No video frames could be decoded from the selected stream or interval." };
      case "pixel_format_unknown":
        return { title: "Pixel format unknown", description: "The video frame does not report a recognized pixel format." };
      case "stream_index_invalid":
        return { title: "Invalid stream index", description: "The selected stream does not exist in this media file." };
      case "invalid_request":
        return { title: "Invalid request", description: "One or more export or preview parameters are incomplete or invalid." };
      case "settings_conflict":
        return { title: "Settings conflict", description: "Settings changed elsewhere. Reload and try again." };
      case "settings_invalid":
        return { title: "Invalid settings", description: "One or more settings values were rejected." };
      case "frame_duration_unresolved":
        return { title: "Frame duration unresolved", description: "The selected frame has no confirmed duration." };
      case "frame_stream_mismatch":
        return { title: "Frame stream mismatch", description: "The index or preview result does not match the active video stream." };
      case "frame_hash_invalid":
        return { title: "Invalid frame hash", description: "The decoded frame digest format is invalid." };
      case "timeline_gap":
        return { title: "Timeline gap detected", description: "Timestamps contain an unexpected gap across adjacent frames." };
      case "timeline_inferred":
        return { title: "Inferred timestamps", description: "The stream lacks reliable PTS values for exact boundary verification." };
      case "timeline_unresolved":
        return { title: "Timeline unresolved", description: "The frame's exact timeline position could not be confirmed." };
      case "timestamp_ambiguous":
        return { title: "Ambiguous timestamp", description: "Multiple frames match the same timestamp." };
      case "tool_failed":
        return { title: "Media tool failed", description: "The underlying media tool exited with an error. Check the task log." };
      case "tool_timeout":
        return { title: "Media tool timed out", description: "The media tool did not finish in time. Retry or choose a smaller range." };
      case "tool_output_limit":
        return { title: "Media tool output limit exceeded", description: "The media tool output exceeded the allowed buffer." };
      case "tool_output_invalid":
        return { title: "Invalid media tool output", description: "The media tool output could not be parsed." };
      case "tool_version_mismatch":
        return { title: "Media tool version mismatch", description: "The bundled media tool version does not match expectations." };
      case "tool_checksum_mismatch":
        return { title: "Media tool checksum mismatch", description: "The bundled media tool failed integrity verification." };
      case "tool_start_failed":
        return { title: "Media tool failed to start", description: "Could not launch the bundled media tool. Check the installation folder." };
      case "cancelled":
        return { title: "Cancelled", description: "The operation was cancelled." };
      default:
        return { title: notice.code, description: JSON.stringify(d) };
    }
  },
};
