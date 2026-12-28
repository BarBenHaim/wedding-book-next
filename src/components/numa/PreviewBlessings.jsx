'use client'

import Blessings from './Blessings'
import { previewRequest } from './previewApi'
import useBlessings from '@/app/manage/[token]/blessings/useBlessings'

export default function PreviewBlessings() {
    const b = useBlessings('preview', previewRequest)
    return b.status === 'ready' ? <Blessings b={b} token='preview' /> : null
}
