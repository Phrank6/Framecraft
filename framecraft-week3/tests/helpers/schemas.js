// Small re-exports for John's tests (not a test file itself: tests/*.test.js is the glob).
import { SceneBreakdownSchema } from '../../src/script/extract.js';
export { validateStoryboard } from '../../src/schema/storyboard.schema.js';
export const SceneBreakdownSchemaCheck = b => SceneBreakdownSchema.safeParse(b).success;
