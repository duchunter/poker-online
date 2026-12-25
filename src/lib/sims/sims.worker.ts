// Runs one simulation at a time, away from the page (see ./ask).

import { answer, type Question } from './answer'

self.onmessage = ({ data }: MessageEvent<Question>) => self.postMessage(answer(data))
