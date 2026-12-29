import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "bit-bat",
		compatibilityDate: "2026-12-01",
		workersDev: false,
		previewUrls: false,
		domains: [
			"bit-bat.specdriven.app",
		],
	},
});
