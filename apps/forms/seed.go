package forms

import (
	"context"
	"log"
	"os"
	"strings"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

// websiteDefinition is the built-in starter SurveyJS definition. Amounts are
// editable placeholders (IRR): the `price_est` calculation starts at its
// baseValue and each selected choice option applies add/subtract/reset
// effects; `monthly` is a formula derived from it.
const websiteDefinition = `{
  "showProgressBar": "top",
  "calculations": [
    {
      "key": "price_est",
      "label": "برآورد قیمت",
      "baseValue": 250000000,
      "format": "currency",
      "primary": true
    },
    {
      "key": "monthly",
      "label": "پرداخت ماهانه (۱۲ ماه)",
      "expression": "round(price_est / 12)",
      "format": "currency"
    }
  ],
  "pages": [
    {
      "name": "projectType",
      "title": "نوع وب‌سایت",
      "elements": [
        {
          "type": "radiogroup",
          "name": "siteType",
          "title": "نوع وب‌سایت",
          "isRequired": true,
          "choices": [
            { "value": "corporate", "text": "وب‌سایت شرکتی" },
            { "value": "catalog", "text": "کاتالوگ محصولات و خدمات",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 40000000 }] },
            { "value": "custom", "text": "وب‌سایت کاملاً اختصاصی",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 150000000 }] }
          ]
        }
      ]
    },
    {
      "name": "features",
      "title": "امکانات موردنیاز",
      "elements": [
        {
          "type": "checkbox",
          "name": "features",
          "title": "امکانات موردنیاز",
          "choices": [
            { "value": "seo_pages", "text": "صفحات اختصاصی سئو",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 30000000 }] },
            { "value": "virtual_tour", "text": "تور مجازی مجموعه",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 60000000 }] },
            { "value": "cms", "text": "پنل مدیریت محتوا",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 15000000 }] },
            { "value": "multilingual", "text": "چندزبانه بودن",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 45000000 }] },
            { "value": "analytics", "text": "آمار بازدید و تحلیل کاربران",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 20000000 }] },
            { "value": "integrations", "text": "اتصال به سیستم‌های دیگر",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 80000000 }] }
          ]
        }
      ]
    },
    {
      "name": "designLevel",
      "title": "سطح طراحی",
      "elements": [
        {
          "type": "radiogroup",
          "name": "designLevel",
          "title": "سطح طراحی",
          "isRequired": true,
          "choices": [
            { "value": "standard", "text": "استاندارد" },
            { "value": "professional", "text": "حرفه‌ای و اختصاصی",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 70000000 }] },
            { "value": "premium", "text": "طراحی ویژه و کاملاً سفارشی",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 180000000 }] }
          ]
        }
      ]
    },
    {
      "name": "devMethod",
      "title": "روش توسعه",
      "elements": [
        {
          "type": "radiogroup",
          "name": "devMethod",
          "title": "روش توسعه",
          "isRequired": true,
          "choices": [
            { "value": "kaizengo", "text": "مبتنی بر پلتفرم KaizenGo" },
            { "value": "custom", "text": "توسعه کاملاً اختصاصی",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 120000000 }] }
          ]
        }
      ]
    },
    {
      "name": "customer",
      "title": "مشخصات مشتری",
      "elements": [
        { "type": "text", "name": "customerCompany", "title": "نام شرکت", "isRequired": true },
        { "type": "text", "name": "customerName", "title": "نام و نام خانوادگی", "isRequired": true },
        { "type": "text", "inputType": "tel", "name": "customerPhone", "title": "شماره تماس", "isRequired": true },
        { "type": "text", "inputType": "email", "name": "customerEmail", "title": "ایمیل" },
        { "type": "comment", "name": "customerNote", "title": "نیازها و توضیحات شما" }
      ]
    }
  ]
}`

// seedWebsiteForm inserts the starter website form for the org of the admin
// user when the org has no question forms yet. Staff edit it afterwards in
// the visual designer (Questions → click a form).
func seedWebsiteForm(host *module.Host, events *engine.EventsSetup) error {
	// WithInternal (not WithInternalWrite): Setup has no principal, and
	// model ACL must be skipped entirely for seed reads/writes.
	ctx := engine.WithInternal(context.Background())

	identity, err := engine.ModelsFromHost(host, "identity")
	if err != nil {
		log.Printf("forms: identity models unavailable, skipping form seed: %v", err)
		return nil
	}

	adminEmail := strings.ToLower(strings.TrimSpace(os.Getenv("KaizenGo_ADMIN_EMAIL")))
	if adminEmail == "" {
		adminEmail = "admin@kaizengo.local"
	}

	users, err := identity.ListAll(ctx, "user")
	if err != nil {
		log.Printf("forms: cannot list users for seed: %v", err)
		return nil
	}

	orgID, authorID := "", ""
	for _, u := range users {
		if strings.EqualFold(recString(u, "email"), adminEmail) {
			orgID, authorID = recString(u, "orgId"), recString(u, "id")
			break
		}
	}
	if orgID == "" {
		log.Printf("forms: admin user %s not found, skipping form seed", adminEmail)
		return nil
	}

	models := events.Models
	existing, err := models.List(ctx, orgID, "question_form")
	if err != nil {
		return err
	}
	if len(existing) > 0 {
		return nil
	}

	form, err := models.Create(ctx, orgID, authorID, "question_form", map[string]any{
		"name":        "website",
		"title":       "پیشنهاد طراحی و توسعه وب‌سایت",
		"kind":        "website",
		"description": "فرم تعاملی انتخاب امکانات و تأیید پیشنهاد طراحی و توسعه وب‌سایت",
		"currency":    "IRR",
		"active":      true,
		"definition":  websiteDefinition,
	})
	if err != nil {
		return err
	}

	log.Printf("forms: seeded website question form %s for org %s", recString(form, "id"), orgID)
	return nil
}
