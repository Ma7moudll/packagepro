"use client"

import { useState } from "react"
import { useToast } from "@/hooks/use-toast"
import { submitFormIntake, type FormIntakeSource } from "@/lib/api/form-intake"

/**
 * Wraps a marketing form's fields and submit button. Serializes the named
 * fields (including shadcn Selects, which need their `name` prop set) and
 * posts them to the single form-intake endpoint, tagged with `source`.
 */
export function IntakeForm({
  source,
  className,
  children,
  successTitle = "Sent",
  successDescription = "We'll contact you",
  errorTitle = "Error",
  errorDescription = "Failed to submit. Please try again.",
}: {
  source: FormIntakeSource
  className?: string
  children: React.ReactNode
  successTitle?: string
  successDescription?: string
  errorTitle?: string
  errorDescription?: string
}) {
  const { toast } = useToast()
  const [submitting, setSubmitting] = useState(false)

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    const form = event.currentTarget
    setSubmitting(true)
    try {
      await submitFormIntake(source, new FormData(form))
      toast({ title: successTitle, description: successDescription })
      form.reset()
    } catch {
      toast({
        title: errorTitle,
        description: errorDescription,
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className={className}>
      <fieldset disabled={submitting} className="contents">
        {children}
      </fieldset>
    </form>
  )
}
