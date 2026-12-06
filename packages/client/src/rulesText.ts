// The rules reference's text (data/locales/en.rules.json), registered with the rules chunk, not with the first screen
import enRules from '../../../data/locales/en.rules.json';
import { registerMessages } from './i18n';

registerMessages(enRules);
