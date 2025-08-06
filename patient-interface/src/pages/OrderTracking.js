import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Container,
  Typography,
  Card,
  CardContent,
  Box,
  Stepper,
  Step,
  StepLabel,
  StepContent,
  Chip,
  Button,
  Grid,
  Paper,
  List,
  ListItem,
  ListItemText,
  ListItemIcon,
  Divider,
  Alert,
  CircularProgress,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
} from '@mui/material';
import {
  LocalShipping,
  CheckCircle,
  Schedule,
  LocationOn,
  Phone,
  Email,
  Refresh,
  QrCode,
  Share,
  Download,
  Star,
  Warning,
} from '@mui/icons-material';
import { format, formatDistanceToNow } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useQuery } from 'react-query';
import QRCode from 'qrcode';
import toast from 'react-hot-toast';

import { orderService } from '../services/orderService';
import { useNotifications } from '../context/NotificationContext';
import LoadingSpinner from '../components/LoadingSpinner';
import ErrorMessage from '../components/ErrorMessage';

// Configuration des étapes de livraison
const deliverySteps = [
  {
    id: 'validated',
    label: 'Commande validée',
    description: 'Votre prescription a été validée par l\'hôpital',
    icon: CheckCircle,
    color: 'success',
  },
  {
    id: 'pharmacy_preparing',
    label: 'Préparation pharmacie',
    description: 'La pharmacie centrale prépare votre commande',
    icon: Schedule,
    color: 'warning',
  },
  {
    id: 'ready_for_delivery',
    label: 'Prêt pour livraison',
    description: 'Votre commande est prête et assignée à un livreur',
    icon: LocalShipping,
    color: 'info',
  },
  {
    id: 'in_transit',
    label: 'En cours de livraison',
    description: 'Votre commande est en route vers votre domicile',
    icon: LocationOn,
    color: 'primary',
  },
  {
    id: 'delivered',
    label: 'Livrée',
    description: 'Votre commande a été livrée avec succès',
    icon: CheckCircle,
    color: 'success',
  },
];

function OrderTracking() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { subscribeToOrderUpdates, unsubscribeFromOrderUpdates } = useNotifications();
  
  const [qrCodeDialog, setQrCodeDialog] = useState(false);
  const [qrCodeData, setQrCodeData] = useState('');
  const [feedbackDialog, setFeedbackDialog] = useState(false);
  const [rating, setRating] = useState(0);

  // Requête pour obtenir les détails de la commande
  const {
    data: order,
    isLoading,
    error,
    refetch,
  } = useQuery(
    ['order', orderId],
    () => orderService.getOrderDetails(orderId),
    {
      refetchInterval: 30000, // Actualiser toutes les 30 secondes
      enabled: !!orderId,
    }
  );

  // S'abonner aux mises à jour en temps réel
  useEffect(() => {
    if (orderId) {
      subscribeToOrderUpdates(orderId, (update) => {
        toast.success(update.message);
        refetch(); // Actualiser les données
      });

      return () => {
        unsubscribeFromOrderUpdates(orderId);
      };
    }
  }, [orderId, subscribeToOrderUpdates, unsubscribeFromOrderUpdates, refetch]);

  // Générer le QR code pour partager le suivi
  const generateQRCode = async () => {
    try {
      const trackingUrl = `${window.location.origin}/orders/${orderId}/track`;
      const qrCodeDataUrl = await QRCode.toDataURL(trackingUrl);
      setQrCodeData(qrCodeDataUrl);
      setQrCodeDialog(true);
    } catch (error) {
      toast.error('Erreur lors de la génération du QR code');
    }
  };

  // Partager le lien de suivi
  const shareTracking = async () => {
    const trackingUrl = `${window.location.origin}/orders/${orderId}/track`;
    
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Suivi de commande pharmaceutique',
          text: `Suivez ma commande de médicaments : ${orderId}`,
          url: trackingUrl,
        });
      } catch (error) {
        if (error.name !== 'AbortError') {
          copyToClipboard(trackingUrl);
        }
      }
    } else {
      copyToClipboard(trackingUrl);
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text).then(() => {
      toast.success('Lien copié dans le presse-papiers');
    });
  };

  // Soumettre une évaluation
  const submitFeedback = async () => {
    try {
      await orderService.submitFeedback(orderId, {
        rating,
        timestamp: new Date().toISOString(),
      });
      setFeedbackDialog(false);
      toast.success('Merci pour votre évaluation !');
      refetch();
    } catch (error) {
      toast.error('Erreur lors de l\'envoi de l\'évaluation');
    }
  };

  // Obtenir l'étape active actuelle
  const getActiveStep = () => {
    if (!order) return 0;
    return deliverySteps.findIndex(step => step.id === order.status);
  };

  // Obtenir le statut d'une étape
  const getStepStatus = (stepIndex) => {
    const activeStep = getActiveStep();
    if (stepIndex < activeStep) return 'completed';
    if (stepIndex === activeStep) return 'active';
    return 'pending';
  };

  if (isLoading) return <LoadingSpinner />;
  if (error) return <ErrorMessage message="Erreur lors du chargement de la commande" />;
  if (!order) return <ErrorMessage message="Commande non trouvée" />;

  return (
    <Container maxWidth="lg">
      <Box sx={{ mb: 3, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="h4" component="h1">
          Suivi de commande
        </Typography>
        <Box>
          <Tooltip title="Actualiser">
            <IconButton onClick={refetch} color="primary">
              <Refresh />
            </IconButton>
          </Tooltip>
          <Tooltip title="Partager">
            <IconButton onClick={shareTracking} color="primary">
              <Share />
            </IconButton>
          </Tooltip>
          <Tooltip title="QR Code">
            <IconButton onClick={generateQRCode} color="primary">
              <QrCode />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      <Grid container spacing={3}>
        {/* Informations de base */}
        <Grid item xs={12} md={4}>
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Informations de commande
              </Typography>
              <List dense>
                <ListItem>
                  <ListItemText 
                    primary="Numéro de commande" 
                    secondary={order.id} 
                  />
                </ListItem>
                <ListItem>
                  <ListItemText 
                    primary="Date de commande" 
                    secondary={format(new Date(order.createdAt), 'dd/MM/yyyy à HH:mm', { locale: fr })} 
                  />
                </ListItem>
                <ListItem>
                  <ListItemText 
                    primary="Statut" 
                    secondary={
                      <Chip 
                        label={deliverySteps.find(s => s.id === order.status)?.label || order.status}
                        color={deliverySteps.find(s => s.id === order.status)?.color || 'default'}
                        size="small"
                      />
                    } 
                  />
                </ListItem>
                {order.estimatedDelivery && (
                  <ListItem>
                    <ListItemText 
                      primary="Livraison estimée" 
                      secondary={format(new Date(order.estimatedDelivery), 'dd/MM/yyyy à HH:mm', { locale: fr })} 
                    />
                  </ListItem>
                )}
              </List>
            </CardContent>
          </Card>

          {/* Informations du livreur */}
          {order.delivery && order.delivery.driver && (
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Typography variant="h6" gutterBottom>
                  Informations livreur
                </Typography>
                <List dense>
                  <ListItem>
                    <ListItemText 
                      primary="Nom" 
                      secondary={order.delivery.driver.name} 
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemIcon>
                      <Phone />
                    </ListItemIcon>
                    <ListItemText 
                      primary="Téléphone" 
                      secondary={order.delivery.driver.phone} 
                    />
                  </ListItem>
                  {order.delivery.vehicle && (
                    <ListItem>
                      <ListItemText 
                        primary="Véhicule" 
                        secondary={`${order.delivery.vehicle.type} - ${order.delivery.vehicle.plate}`} 
                      />
                    </ListItem>
                  )}
                  {order.delivery.trackingUrl && (
                    <ListItem>
                      <Button
                        variant="outlined"
                        size="small"
                        startIcon={<LocationOn />}
                        href={order.delivery.trackingUrl}
                        target="_blank"
                        fullWidth
                      >
                        Suivre en temps réel
                      </Button>
                    </ListItem>
                  )}
                </List>
              </CardContent>
            </Card>
          )}
        </Grid>

        {/* Timeline de livraison */}
        <Grid item xs={12} md={8}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Progression de la livraison
              </Typography>
              
              <Stepper 
                activeStep={getActiveStep()} 
                orientation="vertical"
                sx={{ mt: 2 }}
              >
                {deliverySteps.map((step, index) => {
                  const StepIcon = step.icon;
                  const stepStatus = getStepStatus(index);
                  const stepHistory = order.history?.find(h => h.status === step.id);
                  
                  return (
                    <Step key={step.id}>
                      <StepLabel
                        StepIconComponent={() => (
                          <StepIcon
                            color={stepStatus === 'completed' ? 'success' : 
                                   stepStatus === 'active' ? step.color : 'disabled'}
                          />
                        )}
                      >
                        <Typography variant="subtitle1">
                          {step.label}
                        </Typography>
                      </StepLabel>
                      <StepContent>
                        <Typography variant="body2" color="text.secondary">
                          {step.description}
                        </Typography>
                        {stepHistory && (
                          <Typography variant="caption" display="block" sx={{ mt: 1 }}>
                            {format(new Date(stepHistory.timestamp), 'dd/MM/yyyy à HH:mm', { locale: fr })}
                            {stepHistory.message && ` - ${stepHistory.message}`}
                          </Typography>
                        )}
                        {stepStatus === 'active' && order.currentLocation && (
                          <Alert severity="info" sx={{ mt: 2 }}>
                            <strong>Position actuelle :</strong> {order.currentLocation}
                            {order.estimatedTimeRemaining && (
                              <><br />
                              <strong>Temps estimé :</strong> {order.estimatedTimeRemaining} minutes
                              </>
                            )}
                          </Alert>
                        )}
                      </StepContent>
                    </Step>
                  );
                })}
              </Stepper>

              {/* Bouton d'évaluation après livraison */}
              {order.status === 'delivered' && !order.feedback && (
                <Box sx={{ mt: 3, textAlign: 'center' }}>
                  <Button
                    variant="contained"
                    color="primary"
                    startIcon={<Star />}
                    onClick={() => setFeedbackDialog(true)}
                  >
                    Évaluer cette livraison
                  </Button>
                </Box>
              )}
            </CardContent>
          </Card>

          {/* Médicaments commandés */}
          <Card sx={{ mt: 3 }}>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Médicaments commandés
              </Typography>
              <List>
                {order.medications?.map((medication, index) => (
                  <React.Fragment key={index}>
                    <ListItem>
                      <ListItemText
                        primary={medication.name}
                        secondary={
                          <Box>
                            <Typography variant="body2">
                              Quantité: {medication.quantity} {medication.unit}
                            </Typography>
                            <Typography variant="body2">
                              Dosage: {medication.dosage}
                            </Typography>
                            {medication.instructions && (
                              <Typography variant="body2" color="text.secondary">
                                Instructions: {medication.instructions}
                              </Typography>
                            )}
                          </Box>
                        }
                      />
                    </ListItem>
                    {index < order.medications.length - 1 && <Divider />}
                  </React.Fragment>
                ))}
              </List>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Dialog QR Code */}
      <Dialog open={qrCodeDialog} onClose={() => setQrCodeDialog(false)}>
        <DialogTitle>QR Code de suivi</DialogTitle>
        <DialogContent sx={{ textAlign: 'center' }}>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Scannez ce code pour accéder au suivi
          </Typography>
          {qrCodeData && (
            <img src={qrCodeData} alt="QR Code" style={{ maxWidth: '200px' }} />
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setQrCodeDialog(false)}>Fermer</Button>
        </DialogActions>
      </Dialog>

      {/* Dialog d'évaluation */}
      <Dialog open={feedbackDialog} onClose={() => setFeedbackDialog(false)}>
        <DialogTitle>Évaluer cette livraison</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Comment évaluez-vous cette livraison ?
          </Typography>
          <Box sx={{ display: 'flex', justifyContent: 'center', mb: 2 }}>
            {[1, 2, 3, 4, 5].map((star) => (
              <IconButton
                key={star}
                onClick={() => setRating(star)}
                color={star <= rating ? 'warning' : 'default'}
              >
                <Star />
              </IconButton>
            ))}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFeedbackDialog(false)}>Annuler</Button>
          <Button 
            onClick={submitFeedback} 
            variant="contained"
            disabled={rating === 0}
          >
            Envoyer
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}

export default OrderTracking;