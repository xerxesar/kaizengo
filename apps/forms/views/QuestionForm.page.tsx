import FormDesigner from '../ui/FormDesigner'

/**
 * Visual form designer (bespoke page). Opened full-page from the Questions
 * list with `?kgRecord=forms.question_form:<id>` for existing forms, or
 * without a record param to create a new form.
 */
export default function QuestionFormPage() {
  return <FormDesigner />
}
