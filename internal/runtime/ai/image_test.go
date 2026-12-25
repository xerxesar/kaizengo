package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/shell"
)

const testPNGDataURL = "data:image/png;base64,iVBORw0KGgo="

func TestConvertUIMessagesIncludesImageParts(t *testing.T) {
	messages, err := convertUIMessages([]uiMessage{
		{
			ID:   "u1",
			Role: "user",
			Parts: []uiPart{
				{Type: "text", Text: "What is in this screenshot?"},
				{Type: "file", URL: testPNGDataURL, MediaType: "image/png", Filename: "shot.png"},
			},
		},
		{
			ID:   "u2",
			Role: "user",
			Parts: []uiPart{
				{Type: "file", URL: testPNGDataURL, MediaType: "image/png", Filename: "only-image.png"},
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 {
		t.Fatalf("messages = %d, want 2", len(messages))
	}

	first, ok := messages[0].Content.([]chatContentPart)
	if !ok {
		t.Fatalf("first content type = %T", messages[0].Content)
	}
	if len(first) != 2 || first[0].Type != "text" || first[0].Text != "What is in this screenshot?" {
		t.Fatalf("first content = %#v", first)
	}
	if first[1].Type != "image_url" || first[1].ImageURL == nil || first[1].ImageURL.URL != testPNGDataURL {
		t.Fatalf("first image part = %#v", first[1])
	}

	second, ok := messages[1].Content.([]chatContentPart)
	if !ok {
		t.Fatalf("second content type = %T", messages[1].Content)
	}
	if len(second) != 2 || second[0].Type != "text" || second[0].Text != defaultImagePrompt {
		t.Fatalf("second content = %#v", second)
	}
}

func TestConvertUIMessagesRejectsInvalidImageAttachments(t *testing.T) {
	cases := []struct {
		name string
		part uiPart
		want string
	}{
		{
			name: "non-image file",
			part: uiPart{Type: "file", URL: "data:application/pdf;base64,QUJD", MediaType: "application/pdf", Filename: "doc.pdf"},
			want: "only PNG, JPEG, WebP, and GIF images",
		},
		{
			name: "unsupported image type",
			part: uiPart{Type: "file", URL: "data:image/svg+xml;base64,PHN2Zz4=", MediaType: "image/svg+xml", Filename: "x.svg"},
			want: "only PNG, JPEG, WebP, and GIF images",
		},
		{
			name: "external url",
			part: uiPart{Type: "file", URL: "https://example.com/a.png", MediaType: "image/png", Filename: "a.png"},
			want: "data URL",
		},
		{
			name: "missing data",
			part: uiPart{Type: "file", URL: "data:image/png;base64,", MediaType: "image/png", Filename: "empty.png"},
			want: "empty",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := convertUIMessages([]uiMessage{{
				Role:  "user",
				Parts: []uiPart{tc.part},
			}})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("err = %v, want %q", err, tc.want)
			}
		})
	}
}

func TestConvertUIMessagesRejectsTooManyImages(t *testing.T) {
	parts := make([]uiPart, 0, maxImagesPerMessage+1)
	for i := 0; i < maxImagesPerMessage+1; i++ {
		parts = append(parts, uiPart{
			Type:      "file",
			URL:       testPNGDataURL,
			MediaType: "image/png",
			Filename:  "shot.png",
		})
	}
	_, err := convertUIMessages([]uiMessage{{Role: "user", Parts: parts}})
	if err == nil || !strings.Contains(err.Error(), "too many images") {
		t.Fatalf("err = %v", err)
	}
}

func TestHandleChatSendsImageToProvider(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{Content: "It is a red square.", FinishReason: "stop"}}}
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "vision-model", MaxSteps: 2}
		},
		provider: provider,
		runShell: func(context.Context, string) shell.Result { return shell.Result{} },
	}

	body, _ := json.Marshal(map[string]any{
		"messages": []map[string]any{{
			"id":   "u1",
			"role": "user",
			"parts": []map[string]any{
				{"type": "text", "text": "Describe this image"},
				{"type": "file", "url": testPNGDataURL, "mediaType": "image/png", "filename": "shot.png"},
			},
		}},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(string(body)))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if len(provider.calls) != 1 {
		t.Fatalf("provider calls = %d", len(provider.calls))
	}
	if len(provider.calls[0]) < 2 {
		t.Fatalf("provider messages = %#v", provider.calls[0])
	}
	content, ok := provider.calls[0][1].Content.([]chatContentPart)
	if !ok || len(content) != 2 || content[1].Type != "image_url" || content[1].ImageURL.URL != testPNGDataURL {
		t.Fatalf("provider user message = %#v", provider.calls[0][1])
	}
}
