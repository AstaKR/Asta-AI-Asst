from django.urls import path

from . import views

urlpatterns = [
    path("business/", views.BusinessCreateView.as_view(), name="business-create"),
    path("business/me/", views.BusinessMeView.as_view(), name="business-me"),
    path("business/pin/", views.BusinessPinView.as_view(), name="business-pin"),
]
