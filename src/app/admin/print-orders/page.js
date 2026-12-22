'use client'

// /admin/print-orders: the order screen for the print supplier (see OrdersScreen.jsx).

import SuperAdminOnly from '../ui/SuperAdminGate'
import OrdersScreen from './OrdersScreen'

export default function PrintOrdersPage() {
    return (
        <SuperAdminOnly>
            <OrdersScreen />
        </SuperAdminOnly>
    )
}
