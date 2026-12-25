package mines

import (
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	app := engine.New(engine.Options{
		AppName:    "mines",
		Version:    "0.3.0",
		AutoSchema: true,
	})
	app.
		Hooks("rock", engine.Hooks{
			BeforeCreate: catalogBeforeCreate(true),
			BeforeUpdate: normalizeRockCode,
		}).
		Hooks("veinlet", engine.Hooks{BeforeCreate: catalogBeforeCreate(false)}).
		Hooks("alteration", engine.Hooks{BeforeCreate: catalogBeforeCreate(false)}).
		Hooks("mineral", engine.Hooks{
			BeforeCreate: catalogBeforeCreate(true),
			BeforeUpdate: normalizeRockCode,
		}).
		Hooks("color", engine.Hooks{BeforeCreate: catalogBeforeCreate(false)}).
		Hooks("element", engine.Hooks{
			BeforeCreate: catalogBeforeCreate(false),
			BeforeUpdate: normalizeRockCode,
		}).
		Hooks("borehole", boreholeHooks()).
		Hooks("drilling", drillingHooks()).
		Hooks("drilling_line", drillingLineHooks()).
		Hooks("stop", stopHooks()).
		Hooks("log", logHooks()).
		Hooks("log_mineralization", logMineralizationHooks()).
		Hooks("sample", sampleHooks()).
		Hooks("sample_result", sampleResultHooks()).
		Hooks("batch", batchHooks()).
		Command("prepareSampleResults", prepareSampleResultsHandler).
		Command("prepareBatchResults", prepareBatchResultsHandler).
		Command("sendSamplesForAnalysis", sendSamplesForAnalysisHandler).
		Command("sendSamples", sendSamplesForAnalysisHandler).
		Command("resetSampleDraft", resetSampleDraftHandler).
		Command("returnSampleToDraft", returnSampleToDraftHandler)
	module.Register(app)
}
