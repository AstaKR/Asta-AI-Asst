from django.urls import path

from . import counter_views, views

urlpatterns = [
    path("business/", views.BusinessCreateView.as_view(), name="business-create"),
    path("business/me/", views.BusinessMeView.as_view(), name="business-me"),
    path("business/pin/", views.BusinessPinView.as_view(), name="business-pin"),
    path("business/usage/", views.UsageView.as_view(), name="business-usage"),
    path("business/usage.csv", views.UsageCsvView.as_view(), name="business-usage-csv"),
    path("business/plans/", views.BuyablePlansView.as_view(), name="business-plans"),
    path("business/billing/subscribe/", views.SubscribeView.as_view(), name="business-subscribe"),
    path("billing/razorpay/webhook/", counter_views.RazorpayWebhookView.as_view(), name="razorpay-webhook"),
    path("business/devices/pairing-code/", views.PairingCodeView.as_view(), name="business-pairing-code"),
    path("business/devices/<int:device_id>/", views.DeviceRevokeView.as_view(), name="business-device"),
    path("counter/pair/", counter_views.PairView.as_view(), name="counter-pair"),
    path("counter/heartbeat/", counter_views.HeartbeatView.as_view(), name="counter-heartbeat"),
    path("counter/config/", counter_views.ConfigView.as_view(), name="counter-config"),
    path("counter/unpair/", counter_views.UnpairView.as_view(), name="counter-unpair"),
    path("counter/verify-pin/", counter_views.VerifyPinView.as_view(), name="counter-verify-pin"),
    path("counter/translate/", counter_views.CounterTextView.as_view(), name="counter-translate"),
    path("counter/speech/", counter_views.CounterSpeechView.as_view(), name="counter-speech"),
    path("counter/speak/", counter_views.CounterSpeakView.as_view(), name="counter-speak"),
]
