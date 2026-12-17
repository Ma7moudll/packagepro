import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { HelpCircle, MessageSquare } from "lucide-react"
import Link from "next/link"

export default function FAQPage() {
  const faqCategories = [
    {
      title: "Pricing & Payment",
      questions: [
        {
          question: "How is pricing calculated?",
          answer:
            "Pricing is based on product type, quantity, customization complexity, and any special features.",
        },
        {
          question: "What payment methods do you accept?",
          answer:
            "We currently accept bank transfers. Fawry, InstaPay, valU, and bank installment options are coming soon.",
        },
      ],
    },
  ]

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Header */}
      <div className="text-center mb-12">
        <Badge className="mb-4 bg-blue-100 text-blue-800">Help Center</Badge>
        <h1 className="text-3xl lg:text-4xl font-bold text-slate-900 mb-4">Frequently Asked Questions</h1>
        <p className="text-xl text-slate-600 max-w-3xl mx-auto">
          Find answers to common questions about our packaging solutions, ordering process, and services.
        </p>
      </div>

      {/* FAQ Categories */}
      <div className="space-y-8">
        {faqCategories.map((category, categoryIndex) => (
          <Card key={categoryIndex}>
            <CardHeader>
              <CardTitle className="flex items-center">
                <HelpCircle className="mr-2 h-5 w-5 text-emerald-600" />
                {category.title}
              </CardTitle>
              <CardDescription>Common questions about {category.title.toLowerCase()}</CardDescription>
            </CardHeader>
            <CardContent>
              <Accordion type="single" collapsible className="w-full">
                {category.questions.map((faq, questionIndex) => (
                  <AccordionItem key={questionIndex} value={`item-${categoryIndex}-${questionIndex}`}>
                    <AccordionTrigger className="text-left">{faq.question}</AccordionTrigger>
                    <AccordionContent className="text-slate-600">{faq.answer}</AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Contact Section */}
      <div className="mt-16">
        <Card className="bg-emerald-50 border-emerald-200">
          <CardContent className="p-8 text-center">
            <MessageSquare className="mx-auto h-12 w-12 text-emerald-600 mb-4" />
            <h2 className="text-2xl font-bold text-slate-900 mb-4">Still Have Questions?</h2>
            <p className="text-slate-600 mb-6 max-w-2xl mx-auto">
              Can&apos;t find the answer you&apos;re looking for? Our customer support team is here to help you with any questions
              about our packaging solutions.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Button asChild className="bg-emerald-600 hover:bg-emerald-700">
                <Link href="/contact">Contact Support</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
