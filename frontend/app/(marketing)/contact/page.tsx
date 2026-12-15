import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Phone, Mail, MapPin, MessageSquare } from "lucide-react"
import { IntakeForm } from "@/components/forms/intake-form"

export default async function ContactPage({ searchParams }: { searchParams?: Promise<{ product?: string; qty?: string }> }) {
  const params = (await searchParams) ?? {}
  const productSlug = typeof params.product === "string" ? params.product.slice(0, 120) : ""
  const qty = typeof params.qty === "string" ? params.qty.slice(0, 20) : ""
  return (
    <div dir="ltr" className="container mx-auto px-4 py-8">
      {/* Header */}
      <div className="text-center mb-12">
        <h1 className="text-3xl lg:text-4xl font-bold text-slate-900 mb-4">Get in Touch</h1>
        <p className="text-xl text-slate-600 max-w-3xl mx-auto">
          Have a question? We&apos;d love to hear from you. Need a custom quote? We&apos;re here to help you find the perfect
          packaging for your needs.
        </p>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        {/* Contact Form */}
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Send us a Message</CardTitle>
              <CardDescription>We&apos;re here to help! Send us a message and we&apos;ll get back to you as soon as possible.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <IntakeForm source="contact" className="space-y-4">
              {productSlug && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                  Quote request for: <strong>{productSlug}</strong>{qty ? ` · Quantity: ${qty}` : ""}
                  <input type="hidden" name="product" value={productSlug} />
                  {qty && <input type="hidden" name="quantity" value={qty} />}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="firstName">First Name *</Label>
                  <Input id="firstName" name="firstName" placeholder="John" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName">Last Name *</Label>
                  <Input id="lastName" name="lastName" placeholder="Doe" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Email *</Label>
                  <Input id="email" name="email" type="email" placeholder="john@example.com" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone">Phone</Label>
                  <Input id="phone" name="phone" placeholder="Phone number" />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="company">Company (Optional)</Label>
                <Input id="company" name="company" placeholder="Your Company Name" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="inquiry-type">Inquiry Type</Label>
                <Select name="inquiryType">
                  <SelectTrigger>
                    <SelectValue placeholder="What can we help you with?" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="quote">Request a Quote</SelectItem>
                    <SelectItem value="customization">Custom Design Inquiry</SelectItem>
                    <SelectItem value="bulk-order">Bulk Order</SelectItem>
                    <SelectItem value="product-info">Product Information</SelectItem>
                    <SelectItem value="support">Customer Support</SelectItem>
                    <SelectItem value="partnership">Partnership Opportunity</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="message">Message *</Label>
                <Textarea
                  id="message"
                  name="message"
                  placeholder="Tell us about your packaging needs, quantity requirements, timeline, or any other details..."
                  rows={6}
                />
              </div>

              <Button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700">Send Message</Button>
              </IntakeForm>
            </CardContent>
          </Card>
        </div>

        {/* Contact Information */}
        <div className="space-y-6">
          {/* Contact Details */}
          <Card>
            <CardHeader>
              <CardTitle>Contact Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-emerald-100 rounded-lg flex items-center justify-center">
                  <Phone className="h-5 w-5 text-emerald-600" />
                </div>
                <div>
                  <p className="font-medium">Phone</p>
                  <p className="text-slate-600">Contact details coming soon</p>
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                  <Mail className="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <p className="font-medium">Email</p>
                  <p className="text-slate-600">Contact details coming soon</p>
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center">
                  <MapPin className="h-5 w-5 text-purple-600" />
                </div>
                <div>
                  <p className="font-medium">Address</p>
                  <p className="text-slate-600">
                    Contact details coming soon
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-orange-100 rounded-lg flex items-center justify-center">
                  <MessageSquare className="h-5 w-5 text-orange-600" />
                </div>
                <div>
                  <p className="font-medium">WhatsApp</p>
                  <p className="text-slate-600">Contact details coming soon</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
