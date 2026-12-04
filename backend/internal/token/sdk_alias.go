package token

import "account-hub/pkg/chatgpt"

type (
	Profile              = chatgpt.Profile
	RefreshResult        = chatgpt.RefreshResult
	UpstreamClient       = chatgpt.UpstreamClient
	StorageBreakdown     = chatgpt.StorageBreakdown
	StorageUsage         = chatgpt.StorageUsage
	LibraryFile          = chatgpt.LibraryFile
	LibraryPage          = chatgpt.LibraryPage
	DeleteLibraryFile    = chatgpt.DeleteLibraryFile
	LibraryDeleteFailure = chatgpt.LibraryDeleteFailure
	LibraryDeleteResult  = chatgpt.LibraryDeleteResult
	ConversationSummary  = chatgpt.ConversationSummary
	ConversationPage     = chatgpt.ConversationPage
	ConversationAsset    = chatgpt.ConversationAsset
	ConversationMessage  = chatgpt.ConversationMessage
	ConversationDetail   = chatgpt.ConversationDetail
	ContentImage         = chatgpt.ContentImage
)
