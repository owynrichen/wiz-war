// The Library's text (data/locales/en.library.json), registered when a Library module loads, not with the first screen
import enLibrary from '../../../data/locales/en.library.json';
import { registerMessages } from './i18n';

registerMessages(enLibrary);
