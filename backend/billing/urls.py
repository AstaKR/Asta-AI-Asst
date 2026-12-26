from django.urls import path

from . import views

urlpatterns = [
    path("me/plan/", views.MyPlanView.as_view(), name="my-plan"),
    path("me/plan/checkout/", views.CheckoutView.as_view(), name="plan-checkout"),
    path("me/plan/check/", views.PaymentCheckView.as_view(), name="plan-check"),
]
