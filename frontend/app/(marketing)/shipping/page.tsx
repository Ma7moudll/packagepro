import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Truck } from "lucide-react"

// Shipping rates, zones, transit times and delivery hours are not yet confirmed
// by the business. This page shows no invented values; real details are added
// here once they are supplied.
export default function ShippingPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="text-center mb-12">
        <Badge className="mb-4 bg-blue-100 text-blue-800">Shipping Information</Badge>
        <h1 className="text-3xl lg:text-4xl font-bold text-slate-900 mb-4">Shipping & Delivery</h1>
      </div>
      <Card className="max-w-2xl mx-auto">
        <CardHeader>
          <CardTitle className="flex items-center">
            <Truck className="mr-2 h-5 w-5 text-emerald-600" />
            Shipping details coming soon
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-slate-600">
            Shipping rates, delivery areas and delivery times will be published here once confirmed.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
