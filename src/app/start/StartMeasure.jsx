'use client'

// Starts the measuring of /start (lib/startMeasure). Beside the wizard, not inside it.

import { useEffect } from 'react'
import { rememberUtm, startPixel } from '@/lib/startMeasure'

export default function StartMeasure() {
    useEffect(() => {
        rememberUtm(window)
        startPixel(window)
    }, [])
    return null
}
