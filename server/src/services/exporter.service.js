export {
  generateCleanDocxBuffer,
  generateReviewReportDocxBuffer,
} from './exporters/docxGenerator.service.js';
export { computeMinimalDiff } from './exporters/docxMinimalDiff.service.js';
export { patchOriginalDocxBuffer } from './exporters/docxPatcher.service.js';
export { annotateOriginalDocxBuffer } from './exporters/docxReview.service.js';
export { annotateOriginalPdfBuffer, patchOriginalPdfBuffer } from './exporters/pdfExporter.service.js';
