// The campustwin theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in campustwin.settings.json and the generated campustwin.settings.ts;
// change them with `astryx experimental theme editor set campustwin ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {campustwinSettings} from './campustwin.settings';

export const campustwinTheme = defineTheme({
  extends: campustwinSettings,
  name: 'campustwin',
});
